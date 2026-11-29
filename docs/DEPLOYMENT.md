# Deployment

Production build, CI, and running the app on Google Cloud. Back to the [README](../README.md).

## Production image

The [`Dockerfile`](../Dockerfile) builds one image that runs the API **and serves the built UI**.

- **Multi-stage build.** Dependencies are installed and code is compiled in throwaway stages.
  The runtime stage gets only the compiled JS, production `node_modules` (about 54 MB), and
  `web/dist`. npm and yarn are removed.
- **Non-root:** the app runs as the `node` user.
- **Healthcheck:** a `HEALTHCHECK` on `/api/health`.
- **Graceful shutdown:** Node handles SIGTERM itself (see [Process lifecycle](../README.md#operability)).
- **Caching:** `index.html` is `no-cache`, and hashed `/assets/*` are
  `max-age=31536000, immutable`.
- **Client-side routes** (`/contacts/123/edit`) get the app shell. Unknown `/api/*` paths still
  get the JSON 404.
- **Migrations use the same image,** run as a separate release step:
  `node api/dist/migrate.js`.

```bash
# Whole stack locally (MongoDB, then migrate, then app), on http://localhost:8080
JWT_SECRET=$(openssl rand -base64 48) docker compose --profile app up --build
```

`npm run db:up` still starts only MongoDB; the `app` and `migrate` services sit behind the
`app` profile.

## CI ([`.github/workflows/ci.yml`](../.github/workflows/ci.yml))

| Job      | What it runs                                                                                                                                                                                                                   |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `checks` | lint, Prettier, typecheck, OpenAPI drift check (`npm run openapi -- --check`)                                                                                                                                                  |
| `test`   | API + web tests, with a MongoDB 7 service container                                                                                                                                                                            |
| `e2e`    | Playwright and axe against the real stack. The report is uploaded on failure                                                                                                                                                   |
| `docker` | builds the image (with BuildKit layer cache), runs the migration job and then the app as a deploy would, and checks readiness, the UI shell, an SPA deep link, 401 on the API, the CSP header, and that the container stays up |

Jobs run in parallel, and a newer push cancels an older run on the same branch. The workflow
hasn't run on GitHub yet, because this repository has no remote. Each step was run locally,
including the Docker smoke-test commands against the local image.

When CI passes on `main`, [`.github/workflows/deploy.yml`](../.github/workflows/deploy.yml) deploys
to Google Cloud. See below.

## Deploying to Google Cloud

Production runs the image above as **one Cloud Run service**: the API serves the UI, on one
origin. Secrets come from **Secret Manager**, and the database is an external MongoDB reached
by URL.

```
 browser ─HTTPS─▶ Cloud Run service "contacts"          (this image, 0–10 instances, autoscaled)
                    │  env from Secret Manager: MONGO_URL, JWT_SECRET
                    │  JSON logs → Cloud Logging
                    └─(optional VPC egress + Cloud NAT static IP)─▶ production MongoDB (by URL)

 GitHub Actions ─OIDC─▶ Artifact Registry ─▶ Cloud Run Job "contacts-migrate" ─▶ new service revision
```

### How a deploy works ([`deploy.yml`](../.github/workflows/deploy.yml))

1. **Trigger:** CI passes on `main`, or someone runs the workflow by hand. It uses a `production`
   GitHub environment, so required reviewers can be added, and it never runs two deploys at
   once.
2. **Auth:** Workload Identity Federation, so **no service-account key is stored in GitHub**.
3. **Build:** the image is built and pushed to Artifact Registry, tagged with the commit SHA.
4. **Migrate:** `node api/dist/migrate.js` runs as a Cloud Run Job from the same image, with
   the same secrets. **A failed migration stops the deploy** before any traffic moves.
5. **Deploy:** `gcloud run deploy` creates a new revision.
   - Secrets are mounted as env vars: `--set-secrets MONGO_URL=…:latest,JWT_SECRET=…:latest`.
   - Plain settings: `NODE_ENV=production`, `MONGO_DB_NAME`, `TRUST_PROXY=1`.
   - **Startup probe** on `/api/health/ready`, so a revision that can't reach MongoDB never gets
     traffic, and the previous revision keeps serving.
   - **Liveness probe** on `/api/health`.
6. **Smoke test** against the live URL: readiness, the UI shell, and 401 on the API.

### One-time setup

**The quick way:** two scripts in Cloud Shell do everything below and print the GitHub variable
values. They're safe to re-run, and they never print passwords.

```bash
git clone https://github.com/trevorjr31/contact-manager.git && cd contact-manager
PROJECT_ID=your-project-id bash deploy/gcp-setup.sh      # APIs, registry, JWT secret, IAM, Workload Identity Federation
PROJECT_ID=your-project-id bash deploy/gcp-mongo-vm.sh   # MongoDB VM, backups, Mongo URL secret
```

The manual commands, to see or adapt what the scripts do. Replace `PROJECT`, `REGION` (e.g.
`us-central1`) and `OWNER/REPO`:

```bash
gcloud config set project PROJECT
gcloud services enable run.googleapis.com artifactregistry.googleapis.com \
  secretmanager.googleapis.com iamcredentials.googleapis.com

# Image registry
gcloud artifacts repositories create contacts --repository-format=docker --location=REGION
# Delete old images automatically (policy: deploy/artifact-registry-cleanup.json).
# --dry-run first: Artifact Registry logs what it WOULD delete, without deleting anything.
gcloud artifacts repositories set-cleanup-policies contacts --location=REGION \
  --policy=deploy/artifact-registry-cleanup.json --dry-run
gcloud artifacts repositories set-cleanup-policies contacts --location=REGION \
  --policy=deploy/artifact-registry-cleanup.json --no-dry-run

# Secrets. Paste the production Mongo URL; generate a fresh JWT secret.
printf '%s' 'mongodb+srv://USER:PASS@HOST/?retryWrites=true' | \
  gcloud secrets create contacts-mongo-url --data-file=-
openssl rand -base64 48 | tr -d '\n' | gcloud secrets create contacts-jwt-secret --data-file=-

# Runtime identity: can read only these two secrets
gcloud iam service-accounts create contacts-run
for s in contacts-mongo-url contacts-jwt-secret; do
  gcloud secrets add-iam-policy-binding $s \
    --member=serviceAccount:contacts-run@PROJECT.iam.gserviceaccount.com \
    --role=roles/secretmanager.secretAccessor
done

# Deploy identity, used by GitHub Actions
gcloud iam service-accounts create contacts-deploy
for r in roles/run.admin roles/artifactregistry.writer; do
  gcloud projects add-iam-policy-binding PROJECT \
    --member=serviceAccount:contacts-deploy@PROJECT.iam.gserviceaccount.com --role=$r
done
gcloud iam service-accounts add-iam-policy-binding contacts-run@PROJECT.iam.gserviceaccount.com \
  --member=serviceAccount:contacts-deploy@PROJECT.iam.gserviceaccount.com \
  --role=roles/iam.serviceAccountUser

# Workload Identity Federation: only this repository can act as the deploy identity
gcloud iam workload-identity-pools create github --location=global
gcloud iam workload-identity-pools providers create-oidc github \
  --location=global --workload-identity-pool=github \
  --issuer-uri=https://token.actions.githubusercontent.com \
  --attribute-mapping=google.subject=assertion.sub,attribute.repository=assertion.repository \
  --attribute-condition="assertion.repository=='OWNER/REPO'"
gcloud iam service-accounts add-iam-policy-binding contacts-deploy@PROJECT.iam.gserviceaccount.com \
  --role=roles/iam.workloadIdentityUser \
  --member="principalSet://iam.googleapis.com/projects/PROJECT_NUMBER/locations/global/workloadIdentityPools/github/attribute.repository/OWNER/REPO"
```

**Image cleanup.** Every deploy pushes a new image, and Artifact Registry keeps them all
unless told otherwise. The free storage allowance is about 0.5 GB. The policy in
[`deploy/artifact-registry-cleanup.json`](../deploy/artifact-registry-cleanup.json):

| Rule                        | Effect                                                                                   |
| --------------------------- | ---------------------------------------------------------------------------------------- |
| `keep-10-most-recent`       | **Always keeps the 10 newest images**, whatever their age. Keep rules beat delete rules. |
| `delete-untagged`           | Deletes untagged images (left behind by re-pushed tags) after 1 day                      |
| `delete-older-than-14-days` | Deletes anything else older than 14 days                                                 |

- **Rollback:** the 10 newest images include the one currently serving, plus 9 earlier
  revisions to roll back to in Cloud Run. A revision whose image has been deleted can't start
  again, so roll back only within those 10.
- **Storage in practice:** layers are shared between images, because the Node base image and
  dependencies rarely change. Ten images take far less than 10× one image's size.
- **When it runs:** Artifact Registry applies the policy about once a day, so deletions aren't
  immediate.
- **Changing it:** edit the JSON and re-run the `set-cleanup-policies` command. It's applied
  once by an admin rather than by the deploy workflow, so the deploy identity keeps only the
  `artifactregistry.writer` role.

Then set these **GitHub repository variables**. None of them are secret.

| Variable                                                                                                             | Value                                                                                                                  |
| -------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `GCP_PROJECT_ID`, `GCP_REGION`                                                                                       | your project and region                                                                                                |
| `GCP_WIF_PROVIDER`                                                                                                   | `projects/PROJECT_NUMBER/locations/global/workloadIdentityPools/github/providers/github`                               |
| `GCP_DEPLOY_SA`                                                                                                      | `contacts-deploy@PROJECT.iam.gserviceaccount.com`                                                                      |
| `GCP_RUNTIME_SA`                                                                                                     | `contacts-run@PROJECT.iam.gserviceaccount.com`                                                                         |
| `MONGO_DB_NAME`                                                                                                      | the production database name (default `contacts`)                                                                      |
| optional: `CLOUD_RUN_SERVICE`, `CLOUD_RUN_MIGRATE_JOB`, `GCP_ARTIFACT_REPO`, `MONGO_URL_SECRET`, `JWT_SECRET_SECRET` | override the default names used above                                                                                  |
| optional: `CLOUD_RUN_MIN_INSTANCES` / `CLOUD_RUN_MAX_INSTANCES`                                                      | default 0 / 10. Set the minimum to 1 to avoid cold starts                                                              |
| optional: `CLOUD_RUN_VPC_NETWORK` + `CLOUD_RUN_VPC_SUBNET`                                                           | Direct VPC egress, e.g. to reach the MongoDB VM on its private IP (see [Self-hosted MongoDB](#self-hosted-mongodb-vm)) |
| optional: `CLOUD_RUN_VPC_EGRESS`                                                                                     | `private-ranges-only` (default; no Cloud NAT needed) or `all-traffic` (needs Cloud NAT)                                |

### How the app fits Cloud Run

| Concern         | How it's handled                                                                                                                                                                                                                           |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Port            | Deployed with `--port 3000`, matching the image. Cloud Run sets `PORT`, which the app reads.                                                                                                                                               |
| Secrets         | `MONGO_URL` and `JWT_SECRET` come only from Secret Manager, as env vars. They aren't in the image, the repo or GitHub. The app never logs the Mongo URL, and refuses to start without a ≥32-character JWT secret or a database name.       |
| Database name   | Hosted Mongo URLs often have no `/dbname`. `MONGO_DB_NAME` supplies it, and startup fails if it's missing rather than writing to `test`.                                                                                                   |
| Client IP       | `TRUST_PROXY=1`. Google's front end appends the real client IP to `X-Forwarded-For`, so the login rate limit sees users, not Google. Use `2` if you put an external HTTPS load balancer in front.                                          |
| TLS and cookies | Cloud Run serves HTTPS. `COOKIE_SECURE` defaults to true in production, and HSTS is on.                                                                                                                                                    |
| Shutdown        | Cloud Run sends SIGTERM and allows 10s. The app stops taking requests and drains within that window.                                                                                                                                       |
| Logs            | JSON on stdout with `severity` and `message`, so Cloud Logging shows levels and summaries natively. Filter by `jsonPayload.correlationId`.                                                                                                 |
| Scaling         | The app is stateless (JWT sessions), so Cloud Run can scale it freely. `--concurrency 80`, 1 vCPU, 512 MiB.                                                                                                                                |
| Rate limiting   | The login limit is in memory per instance, so with N instances the effective limit is up to N×. For a strict global limit, put Cloud Armor rate limiting on an external HTTPS load balancer, or back the limiter with Memorystore (Redis). |
| Secret rotation | `:latest` is read when an instance starts. After adding a new secret version, redeploy (or run the workflow) to pick it up. Rotating `JWT_SECRET` signs everyone out, by design.                                                           |
| Custom domain   | Cloud Run domain mapping, or an external HTTPS load balancer (needed anyway for Cloud Armor).                                                                                                                                              |

### Reaching MongoDB

Three ways to connect, from most to least exposed. **Production uses the third.**

- **A public endpoint with TLS** (e.g. a hosted cluster): Cloud Run's outbound IPs aren't fixed,
  so an IP allowlist would need `0.0.0.0/0`. For a fixed IP, set `CLOUD_RUN_VPC_NETWORK` /
  `CLOUD_RUN_VPC_SUBNET` (Direct VPC egress) **and `CLOUD_RUN_VPC_EGRESS=all-traffic`**, then add
  Cloud NAT with a reserved IP and allowlist only that. With the default `private-ranges-only`,
  traffic to a public address skips the VPC, and NAT, entirely.
- **Private networking to a hosted cluster** (VPC peering or Private Service Connect): the
  database gets a private address in your VPC. The same VPC variables, default egress, and no
  public exposure at all.
- **Self-hosted on a VM in the same region:** Cloud Run reaches the VM's private IP
  (`10.128.0.x`) through Direct VPC egress with `private-ranges-only`. The VM also has a public
  IP, but only for outbound traffic (package updates, image pulls, backups). No firewall rule
  lets the internet reach port 27017, so MongoDB is reachable only from inside the VPC. Free.
  See below.
- **The app's Mongo user** needs `readWrite` plus `dbAdmin` on the contacts database only.
  `dbAdmin` is there because migrations create indexes and update collection validators
  (`collMod`), which `readWrite` alone doesn't allow. It has no access to other databases, and
  no user or server administration. This was checked by re-running both migrations against
  existing collections as that user.

### Self-hosted MongoDB (VM)

This is the cheapest setup: MongoDB in Docker on a **free-tier e2-micro** (1 GB RAM, 30 GB disk),
in the same region as Cloud Run (`us-central1`, `us-west1` or `us-east1` for the free tier).
[`deploy/mongo/`](../deploy/mongo/) holds everything that runs on the VM:

| File                  | Purpose                                                                                                                                     |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `docker-compose.yml`  | `mongo:7.0` with auth on, a restart policy and healthcheck, a 640 MB memory cap and rotated logs. **Published on the VM's private IP only** |
| `mongod.conf`         | WiredTiger cache **256 MB** (about 400–500k contacts fully in memory), authorization on, slow-op logging at 100 ms                          |
| `init/01-app-user.sh` | First start only: creates `contacts_app` with `readWrite` + `dbAdmin` on `contacts`, nothing else                                           |
| `backup.sh`           | `mongodump` (gzip archive) → Cloud Storage, keeping the newest N local copies. Meant for nightly cron                                       |
| `.env.example`        | Root and app passwords, the private IP, and the backup bucket. The real `.env` lives only on the VM                                         |

**1. Create the VM** (Debian 12, standard disk, tagged `mongo`, with a service account that can
write backups):

```bash
gcloud iam service-accounts create mongo-vm
gcloud compute instances create mongo --zone=us-central1-a --machine-type=e2-micro \
  --image-family=debian-12 --image-project=debian-cloud \
  --boot-disk-size=30GB --boot-disk-type=pd-standard --tags=mongo \
  --service-account=mongo-vm@PROJECT.iam.gserviceaccount.com --scopes=cloud-platform
gcloud compute instances describe mongo --zone=us-central1-a \
  --format='value(networkInterfaces[0].networkIP)'   # the private IP, e.g. 10.128.0.5
```

The VM keeps an external IP so it can install packages and pull images. Google may bill a small
amount for external IPv4 addresses. Removing it would need Cloud NAT, which costs more.

**2. Firewall.** The `default` network already allows all traffic _within_ the VPC
(`default-allow-internal`), so Cloud Run's Direct VPC egress can reach port 27017. **Make sure no
rule opens 27017 to `0.0.0.0/0`.** Then close what the default network leaves open to the internet.
Bots start probing a new VM's SSH within minutes.

```bash
gcloud services enable iap.googleapis.com
gcloud compute firewall-rules delete default-allow-rdp          # Windows remote desktop: not needed
gcloud compute firewall-rules update default-allow-ssh --source-ranges=35.235.240.0/20
```

SSH is then reachable only through **Identity-Aware Proxy** (`gcloud compute ssh --tunnel-through-iap`),
authenticated with your Google account and IAM. Port 22 is closed to everyone else, which was
checked from outside. For a custom VPC, add only:

```bash
gcloud compute firewall-rules create allow-mongo-from-run --network=default \
  --allow=tcp:27017 --source-ranges=10.128.0.0/20 --target-tags=mongo
```

**3. On the VM** (`gcloud compute ssh mongo --zone=us-central1-a --tunnel-through-iap`):

- Install Docker Engine and the Compose plugin from
  [Docker's Debian instructions](https://docs.docker.com/engine/install/debian/).
- Add a 1 GB swap file, so a memory spike slows MongoDB down instead of the OS killing it:
  `sudo fallocate -l 1G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile`
  (add it to `/etc/fstab` to keep it after reboots).
- Copy the bundle (`gcloud compute scp --recurse deploy/mongo mongo:~ --zone=us-central1-a --tunnel-through-iap`),
  then:

```bash
sudo mv ~/mongo /opt/mongo && cd /opt/mongo
cp .env.example .env && chmod 600 .env
# Edit .env: generate both passwords with `openssl rand -base64 32 | tr -d '/+='` (URL-safe),
# set MONGO_BIND_IP to the private IP, and BACKUP_BUCKET to your bucket.
sudo docker compose up -d
sudo docker compose logs mongo | grep "created app user"
```

**4. Point the app at it.** Store the connection string in Secret Manager. The app adds
`MONGO_DB_NAME` and never logs the URL:

```bash
printf '%s' 'mongodb://contacts_app:APP_PASSWORD@10.128.0.5:27017/contacts?authSource=contacts' | \
  gcloud secrets versions add contacts-mongo-url --data-file=-
```

Then set these repository variables:

- `CLOUD_RUN_VPC_NETWORK=default` and `CLOUD_RUN_VPC_SUBNET=default`. Egress stays at the
  default `private-ranges-only`.
- `MONGO_DB_NAME=contacts`.
- `CLOUD_RUN_MAX_INSTANCES=1`. An e2-micro can't feed more instances, and one instance keeps
  the in-memory login limit exact.

Deploy: the migrate job and the startup probe confirm the connection before any traffic moves.

**5. Backups.**

```bash
gcloud storage buckets create gs://PROJECT-mongo-backups --location=us-central1
gcloud storage buckets add-iam-policy-binding gs://PROJECT-mongo-backups \
  --member=serviceAccount:mongo-vm@PROJECT.iam.gserviceaccount.com --role=roles/storage.objectCreator
# Delete backups after 30 days:
echo '{"rule":[{"action":{"type":"Delete"},"condition":{"age":30}}]}' > lifecycle.json
gcloud storage buckets update gs://PROJECT-mongo-backups --lifecycle-file=lifecycle.json
# On the VM, nightly at 03:15 UTC:
echo '15 3 * * * root /opt/mongo/backup.sh >> /var/log/mongo-backup.log 2>&1' | sudo tee /etc/cron.d/mongo-backup
```

**Restore** (test this once, so you know it works):

```bash
cd /opt/mongo && set -a && . ./.env && set +a
sudo gcloud storage cp gs://PROJECT-mongo-backups/mongo/contacts-STAMP.archive.gz backups/
sudo docker compose exec -T mongo mongorestore -u "$MONGO_ROOT_USERNAME" -p "$MONGO_ROOT_PASSWORD" --authenticationDatabase admin \
  --archive=/backups/contacts-STAMP.archive.gz --gzip --drop --nsInclude='contacts.*'
```

**Connecting with MongoDB Compass (or mongosh).** MongoDB has no public port, so connect
through an SSH tunnel. Nothing new is opened in the firewall:

```bash
# Terminal 1: keep this running. Local port 27019 forwards to MongoDB on the VM's private IP.
gcloud compute ssh mongo --zone=us-central1-a --tunnel-through-iap -- -N -L 127.0.0.1:27019:10.128.0.2:27017

# Terminal 2: the root password, from Secret Manager
gcloud secrets versions access latest --secret=contacts-mongo-root-password
```

Then in Compass, connect to
`mongodb://root:PASSWORD@localhost:27019/?authSource=admin&directConnection=true`.

- **Port:** 27019, so it doesn't clash with the local dev MongoDB on 27017.
- **`10.128.0.2`** is the VM's private IP (`MONGO_BIND_IP` in `/opt/mongo/.env`).
- **Compass's built-in SSH option doesn't work here**, by design. Port 22 is closed to the internet,
  and SSH only goes through Identity-Aware Proxy, which Compass can't do. Use the `gcloud` tunnel
  above and a plain Compass connection to `localhost:27019` (Proxy/SSH: None).
- **Root can change or delete production data.** For browsing only, create a read-only user once
  (interactively, so the password is typed at a prompt, not stored in shell history), and connect
  as that user with `authSource=contacts` instead:

  ```bash
  gcloud compute ssh mongo --zone=us-central1-a --tunnel-through-iap
  # on the VM:
  cd /opt/mongo && sudo bash
  set -a; . ./.env; set +a
  docker compose exec mongo mongosh -u "$MONGO_ROOT_USERNAME" -p "$MONGO_ROOT_PASSWORD" --authenticationDatabase admin contacts
  # in mongosh:
  db.createUser({ user: 'compass_ro', pwd: passwordPrompt(), roles: [{ role: 'read', db: 'contacts' }] })
  ```

**Upkeep:**

- Install `unattended-upgrades` for OS security patches.
- For MongoDB patch releases, take a backup, then `docker compose pull && docker compose up -d`.
- Watch disk use (`df -h`) and the backup log.
- If MongoDB goes down, Cloud Run's readiness probe takes the app out of rotation, and the
  migrate job fails loudly on the next deploy.

**Limits:**

- **One node, so no failover:** the VM is a single point of failure.
- **Capacity:** sustained throughput is a few requests per second on the e2-micro's shared CPU.
- **Moving off it** is a `mongodump`/`mongorestore` plus a new secret version: to an e2-small
  (2 GB, about $12 a month), a 3-node replica set, or Atlas. The app only knows `MONGO_URL` and
  `MONGO_DB_NAME`.

**Checked locally**, by running the bundle in Docker with throwaway passwords:

- the app user is created on first start
- reads without logging in are rejected, and the app user can't touch `admin`
- migrations (including the `collMod` path) and a 500-contact seed run as the app user
- `backup.sh` produces an archive
- the production image connects as the app user, reports ready, and never logs the password

The GCP steps above (VM, firewall, Direct VPC egress) were then run against the live project, and
checked by the security checklist below.

### Security checklist (production)

What was locked down, and checked against the live project, before the first deploy:

| Area               | State                                                                                                                                                                                       |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| MongoDB network    | Listens only on the VM's private IP. Port 27017 is **unreachable from the internet** (tested from outside); reachable only inside the VPC                                                   |
| MongoDB auth       | Authorization on. The app uses `contacts_app` (readWrite + dbAdmin on `contacts` only). Root is used only by you, through the tunnel                                                        |
| SSH to the VM      | **Only through Identity-Aware Proxy** (Google login + IAM). Port 22 is closed to the internet (tested), with key-only auth and root login disabled. The RDP rule is deleted                 |
| VM                 | Automatic security updates on, swap, restart policy `unless-stopped`, `.env` mode 600 owned by root                                                                                         |
| Secrets            | Only in Secret Manager. The runtime account can read just the JWT secret and the Mongo URL. The root password is readable only by project owners. None are in the image, the repo or GitHub |
| GitHub → GCP       | Workload Identity Federation, no stored keys. **Only jobs in the `production` environment on `main` of this repo** can get credentials, so pull requests, branches and forks can't          |
| Deploy permissions | `run.admin`, `artifactregistry.writer`, `compute.networkUser`, and acting as the runtime account. Nothing else                                                                              |
| Backups            | Bucket with uniform access and **public access prevention enforced**. The VM can write and read but not delete; a 30-day lifecycle rule cleans up                                           |
| Images             | Private Artifact Registry, with a cleanup policy (keep the 10 newest)                                                                                                                       |
| App                | Strict CSP and HSTS, Secure + SameSite=Strict httpOnly cookie, docs off, login rate limit exact with `CLOUD_RUN_MAX_INSTANCES=1`, no default accounts (`user:create`)                       |

Worth adding later: required reviewers on the GitHub `production` environment (a manual approval
before each deploy), and Cloud Armor rate limits if the app grows.

### Not verified

`gcloud` isn't installed here and there's no GCP project, so **`deploy.yml` hasn't run**. The
YAML is validated, the image and migrate-then-run order are smoke-tested locally, and the
probe and secret flags follow current `gcloud run` syntax. The first real run is where to
confirm them.
