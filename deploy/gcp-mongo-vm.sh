#!/bin/bash
# One-time setup, part 2: the self-hosted MongoDB VM. Run in Cloud Shell after gcp-setup.sh:
#
#   PROJECT_ID=your-project-id bash deploy/gcp-mongo-vm.sh
#
# Creates a free-tier e2-micro VM (Docker installed by deploy/mongo/vm-startup.sh), a backup
# bucket, starts deploy/mongo/ on the VM, and stores the app's connection string in Secret Manager.
# Passwords are generated here, written only to the VM's .env and Secret Manager, never printed.
# Safe to re-run: an existing VM, bucket, .env or secret is kept (MongoDB's data volume is tied to
# the first passwords, so they are never regenerated).
set -euo pipefail

PROJECT_ID="${PROJECT_ID:?Set PROJECT_ID}"
REGION="${REGION:-us-central1}"
ZONE="${ZONE:-${REGION}-a}"
VM="${VM:-mongo}"
BUCKET="gs://${BUCKET_NAME:-${PROJECT_ID}-mongo-backups}"
RUN_SA="contacts-run@${PROJECT_ID}.iam.gserviceaccount.com"
VM_SA="mongo-vm@${PROJECT_ID}.iam.gserviceaccount.com"

say() { printf '\n\033[1m== %s\033[0m\n' "$*"; }
exists() { "$@" >/dev/null 2>&1; }
# New service accounts take a few seconds to become visible to IAM (eventual consistency),
# so a binding right after creating one can fail with "does not exist". Retry for ~80s.
retry() {
  local i
  for i in 1 2 3 4 5 6 7 8; do
    if "$@"; then return 0; fi
    echo "  (not ready yet, retrying in 10s: attempt $i/8)" >&2
    sleep 10
  done
  "$@"
}
# SSH and SCP go through Identity-Aware Proxy: port 22 is closed to the internet.
on_vm() { gcloud compute ssh "$VM" --zone="$ZONE" --tunnel-through-iap --quiet --command="$1"; }

gcloud config set project "$PROJECT_ID" --quiet

say "VM '$VM' (e2-micro, Debian 12, 30 GB standard disk) in $ZONE"
if exists gcloud compute instances describe "$VM" --zone="$ZONE"; then
  echo "VM exists, keeping it"
else
  gcloud compute instances create "$VM" --zone="$ZONE" --machine-type=e2-micro \
    --image-family=debian-12 --image-project=debian-cloud \
    --boot-disk-size=30GB --boot-disk-type=pd-standard --tags=mongo \
    --service-account="$VM_SA" --scopes=cloud-platform \
    --metadata-from-file=startup-script=deploy/mongo/vm-startup.sh
fi
PRIVATE_IP=$(gcloud compute instances describe "$VM" --zone="$ZONE" --format='value(networkInterfaces[0].networkIP)')
echo "private IP: $PRIVATE_IP"

say "Firewall check: port 27017 must NOT be open to the internet"
# Looks only at the allowed protocol/port list of INGRESS rules open to 0.0.0.0/0, flagging anything
# that could cover 27017: all protocols, all TCP ports, a TCP port range, or 27017 itself.
# If the listing itself fails, stop: a security check must never report "ok" by default.
rules=$(gcloud compute firewall-rules list \
  --format='value[separator=";"](name,direction,sourceRanges.list(),allowed[].map().firewall_rule().list())') ||
  { echo "could not list firewall rules" >&2; exit 1; }
risky=$(printf '%s\n' "$rules" | awk -F';' '$2 == "INGRESS" && $3 ~ /(^|,)0\.0\.0\.0\/0(,|$)/ {
  n = split($4, a, ","); for (j = 1; j <= n; j++)
    if (a[j] == "all" || a[j] == "tcp" || a[j] ~ /^tcp:[0-9]+-[0-9]+$/ || a[j] == "tcp:27017") { print $1; break } }' | sort -u)
if [ -n "$risky" ]; then
  echo "WARNING: these rules allow traffic from anywhere that may include 27017: $risky" >&2
else
  echo "ok: no rule opens 27017 to 0.0.0.0/0 (the default network allows it only inside the VPC)"
fi

say "Backup bucket $BUCKET (objects deleted after 30 days)"
exists gcloud storage buckets describe "$BUCKET" ||
  gcloud storage buckets create "$BUCKET" --location="$REGION" --uniform-bucket-level-access
gcloud storage buckets update "$BUCKET" --public-access-prevention --quiet
printf '{"rule":[{"action":{"type":"Delete"},"condition":{"age":30}}]}' > /tmp/lifecycle.json
gcloud storage buckets update "$BUCKET" --lifecycle-file=/tmp/lifecycle.json --quiet
# Create + read (gcloud storage cp checks for an existing object first), but no delete: a
# compromised VM can't wipe the backups, and the 30-day lifecycle rule does the cleanup.
for role in roles/storage.objectCreator roles/storage.objectViewer; do
  retry gcloud storage buckets add-iam-policy-binding "$BUCKET" \
    --member="serviceAccount:${VM_SA}" --role="$role" --quiet >/dev/null
done

say "Waiting for Docker on the VM (first boot installs it, a few minutes)"
for i in $(seq 1 40); do
  if on_vm 'sudo docker compose version' >/dev/null 2>&1; then echo "Docker ready"; break; fi
  [ "$i" = 40 ] && { echo "Docker not ready after ~10 min; check: gcloud compute ssh $VM --zone=$ZONE --tunnel-through-iap --command='sudo journalctl -u google-startup-scripts'" >&2; exit 1; }
  sleep 15
done

say "Copying deploy/mongo to /opt/mongo on the VM"
gcloud compute scp --recurse deploy/mongo "${VM}:~/mongo-bundle" --zone="$ZONE" --tunnel-through-iap --quiet
on_vm 'sudo mkdir -p /opt/mongo && sudo cp -r ~/mongo-bundle/. /opt/mongo/ && rm -rf ~/mongo-bundle && sudo chmod +x /opt/mongo/backup.sh /opt/mongo/init/*.sh'

if on_vm 'sudo test -f /opt/mongo/.env'; then
  say "MongoDB .env already exists on the VM: keeping its passwords"
  NEW_ENV=0
else
  say "Generating MongoDB passwords (not shown)"
  NEW_ENV=1
  ROOT_PW=$(openssl rand -base64 32 | tr -d '/+=\n')
  APP_PW=$(openssl rand -base64 32 | tr -d '/+=\n')
  umask 077
  cat > /tmp/mongo.env <<ENV
MONGO_ROOT_USERNAME=root
MONGO_ROOT_PASSWORD=${ROOT_PW}
APP_DB=contacts
APP_USER=contacts_app
APP_PASSWORD=${APP_PW}
MONGO_BIND_IP=${PRIVATE_IP}
BACKUP_BUCKET=${BUCKET}/mongo
BACKUP_KEEP_LOCAL=3
ENV
  gcloud compute scp /tmp/mongo.env "${VM}:~/mongo.env" --zone="$ZONE" --tunnel-through-iap --quiet
  rm -f /tmp/mongo.env
  on_vm 'sudo mv ~/mongo.env /opt/mongo/.env && sudo chown root:root /opt/mongo/.env && sudo chmod 600 /opt/mongo/.env'
fi

say "Starting MongoDB"
on_vm 'cd /opt/mongo && sudo docker compose up -d'
for i in $(seq 1 36); do
  health=$(on_vm 'cd /opt/mongo && sudo docker compose ps mongo --format "{{.Health}}"' 2>/dev/null || true)
  [ "$health" = healthy ] && { echo "MongoDB healthy"; break; }
  [ "$i" = 36 ] && { echo "MongoDB not healthy; check: sudo docker compose logs mongo (in /opt/mongo)" >&2; exit 1; }
  sleep 10
done

# Secrets are stored right after MongoDB is up, before anything else can fail, so the passwords
# never exist only on the VM. If a previous run stopped before this point, they're read back
# from the VM's .env (into variables only, never printed).
store() { # name, value
  if exists gcloud secrets describe "$1"; then
    printf '%s' "$2" | gcloud secrets versions add "$1" --data-file=- >/dev/null
  else
    printf '%s' "$2" | gcloud secrets create "$1" --data-file=- --replication-policy=automatic >/dev/null
  fi
}
if [ "$NEW_ENV" = 0 ] && ! exists gcloud secrets describe contacts-mongo-url; then
  say "Secrets missing (an earlier run stopped early): reading passwords from the VM's .env"
  APP_PW=$(on_vm "sudo sed -n 's/^APP_PASSWORD=//p' /opt/mongo/.env" | tr -d '\r\n')
  ROOT_PW=$(on_vm "sudo sed -n 's/^MONGO_ROOT_PASSWORD=//p' /opt/mongo/.env" | tr -d '\r\n')
  [ -n "$APP_PW" ] && [ -n "$ROOT_PW" ] || { echo "could not read passwords from /opt/mongo/.env" >&2; exit 1; }
  NEW_ENV=1
fi
if [ "$NEW_ENV" = 1 ]; then
  say "Storing secrets (contacts-mongo-url for the app, contacts-mongo-root-password for you)"
  store contacts-mongo-url "mongodb://contacts_app:${APP_PW}@${PRIVATE_IP}:27017/contacts?authSource=contacts"
  store contacts-mongo-root-password "$ROOT_PW"
  unset ROOT_PW APP_PW
else
  say "Secrets: keeping existing contacts-mongo-url"
fi
retry gcloud secrets add-iam-policy-binding contacts-mongo-url \
  --member="serviceAccount:${RUN_SA}" --role=roles/secretmanager.secretAccessor --quiet >/dev/null

say "Nightly backup at 03:15 UTC (and one now)"
on_vm "echo '15 3 * * * root /opt/mongo/backup.sh >> /var/log/mongo-backup.log 2>&1' | sudo tee /etc/cron.d/mongo-backup >/dev/null && sudo /opt/mongo/backup.sh"

say "Done. Additional GitHub repository variables:"
cat <<VARS
MONGO_DB_NAME=contacts
CLOUD_RUN_VPC_NETWORK=default
CLOUD_RUN_VPC_SUBNET=default
CLOUD_RUN_MAX_INSTANCES=1
VARS
