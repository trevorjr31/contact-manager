#!/bin/bash
# One-time Google Cloud setup for the Contacts app (part 1: everything except the MongoDB VM).
# Run in Cloud Shell, from a clone of the repo:
#
#   git clone https://github.com/trevorjr31/contact-manager.git && cd contact-manager
#   PROJECT_ID=your-project-id bash deploy/gcp-setup.sh
#
# Safe to re-run: anything that already exists is left as it is.
# Creates: APIs, Artifact Registry repo (+ cleanup policy), the JWT secret, two service accounts
# (runtime, deploy) plus the VM's, and Workload Identity Federation for GitHub Actions.
# It does NOT create the MongoDB VM or the Mongo URL secret (part 2: deploy/gcp-mongo-vm.sh).
set -euo pipefail

PROJECT_ID="${PROJECT_ID:?Set PROJECT_ID}"
REGION="${REGION:-us-central1}"
GITHUB_REPO="${GITHUB_REPO:-trevorjr31/contact-manager}"
AR_REPO="${AR_REPO:-contacts}"

say() { printf '\n\033[1m== %s\033[0m\n' "$*"; }
exists() { "$@" >/dev/null 2>&1; }

gcloud config set project "$PROJECT_ID" --quiet
PROJECT_NUMBER=$(gcloud projects describe "$PROJECT_ID" --format='value(projectNumber)')
RUN_SA="contacts-run@${PROJECT_ID}.iam.gserviceaccount.com"
DEPLOY_SA="contacts-deploy@${PROJECT_ID}.iam.gserviceaccount.com"
VM_SA="mongo-vm@${PROJECT_ID}.iam.gserviceaccount.com"

say "Enabling APIs (takes a minute the first time)"
gcloud services enable run.googleapis.com artifactregistry.googleapis.com \
  secretmanager.googleapis.com iamcredentials.googleapis.com iam.googleapis.com \
  sts.googleapis.com compute.googleapis.com cloudresourcemanager.googleapis.com storage.googleapis.com

say "Artifact Registry repository '$AR_REPO' in $REGION"
exists gcloud artifacts repositories describe "$AR_REPO" --location="$REGION" ||
  gcloud artifacts repositories create "$AR_REPO" --repository-format=docker --location="$REGION" \
    --description="Contacts app images"
gcloud artifacts repositories set-cleanup-policies "$AR_REPO" --location="$REGION" \
  --policy=deploy/artifact-registry-cleanup.json --no-dry-run --quiet

say "JWT secret (generated here; never printed)"
if exists gcloud secrets describe contacts-jwt-secret; then
  echo "contacts-jwt-secret already exists, leaving it as is"
else
  openssl rand -base64 48 | tr -d '\n' | gcloud secrets create contacts-jwt-secret --data-file=- --replication-policy=automatic
fi
# The Mongo URL secret is created in part 2, once the VM's private IP and app password exist.

say "Service accounts"
for sa in contacts-run contacts-deploy mongo-vm; do
  exists gcloud iam service-accounts describe "${sa}@${PROJECT_ID}.iam.gserviceaccount.com" ||
    gcloud iam service-accounts create "$sa" --display-name="$sa"
done

say "Permissions"
# Runtime: read the JWT secret (the Mongo URL secret is granted in part 2).
gcloud secrets add-iam-policy-binding contacts-jwt-secret \
  --member="serviceAccount:${RUN_SA}" --role=roles/secretmanager.secretAccessor --quiet >/dev/null
# Deploy: manage Cloud Run services and jobs, push images, run things as the runtime account.
for role in roles/run.admin roles/artifactregistry.writer; do
  gcloud projects add-iam-policy-binding "$PROJECT_ID" \
    --member="serviceAccount:${DEPLOY_SA}" --role="$role" --condition=None --quiet >/dev/null
done
gcloud iam service-accounts add-iam-policy-binding "$RUN_SA" \
  --member="serviceAccount:${DEPLOY_SA}" --role=roles/iam.serviceAccountUser --quiet >/dev/null
# Direct VPC egress: the deployer must be allowed to attach services to the network.
gcloud projects add-iam-policy-binding "$PROJECT_ID" \
  --member="serviceAccount:${DEPLOY_SA}" --role=roles/compute.networkUser --condition=None --quiet >/dev/null

say "Workload Identity Federation for GitHub (only $GITHUB_REPO may deploy)"
exists gcloud iam workload-identity-pools describe github --location=global ||
  gcloud iam workload-identity-pools create github --location=global --display-name="GitHub Actions"
exists gcloud iam workload-identity-pools providers describe github --location=global --workload-identity-pool=github ||
  gcloud iam workload-identity-pools providers create-oidc github \
    --location=global --workload-identity-pool=github --display-name="GitHub" \
    --issuer-uri=https://token.actions.githubusercontent.com \
    --attribute-mapping=google.subject=assertion.sub,attribute.repository=assertion.repository \
    --attribute-condition="assertion.repository=='${GITHUB_REPO}'"
gcloud iam service-accounts add-iam-policy-binding "$DEPLOY_SA" \
  --role=roles/iam.workloadIdentityUser \
  --member="principalSet://iam.googleapis.com/projects/${PROJECT_NUMBER}/locations/global/workloadIdentityPools/github/attribute.repository/${GITHUB_REPO}" \
  --quiet >/dev/null

say "Done. Values for the GitHub repository variables (none are secret):"
cat <<EOF
GCP_PROJECT_ID=${PROJECT_ID}
GCP_REGION=${REGION}
GCP_WIF_PROVIDER=projects/${PROJECT_NUMBER}/locations/global/workloadIdentityPools/github/providers/github
GCP_DEPLOY_SA=${DEPLOY_SA}
GCP_RUNTIME_SA=${RUN_SA}
EOF
echo
echo "Next: part 2 creates the MongoDB VM:  PROJECT_ID=${PROJECT_ID} bash deploy/gcp-mongo-vm.sh"
