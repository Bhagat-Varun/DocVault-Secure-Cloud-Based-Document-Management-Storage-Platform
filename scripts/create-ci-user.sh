#!/usr/bin/env bash
# Create the IAM user GitHub Actions signs in as, give it AdministratorAccess, create an
# access key, and store it as GitHub repository secrets.
#
# Usage: scripts/create-ci-user.sh OWNER/REPO
#   - run with your own admin AWS credentials (aws configure)
#   - with the GitHub CLI (`gh auth login`) the key goes straight into the repo secrets
#     and is never printed; without it the key is printed ONCE for you to paste.
# Re-running rotates the key (the oldest existing key is deleted if the user has two).
set -euo pipefail
export MSYS_NO_PATHCONV=1 MSYS2_ARG_CONV_EXCL="*"
command -v jq >/dev/null 2>&1 || { echo "jq is required (setup.md step 1)" >&2; exit 1; }
REPO="${1:?usage: $0 OWNER/REPO}"
USER_NAME="${CI_USER_NAME:-docvault-prod-github}"

if ! aws iam get-user --user-name "$USER_NAME" >/dev/null 2>&1; then
  aws iam create-user --user-name "$USER_NAME" --tags Key=Project,Value=docvault >/dev/null
  echo "created IAM user $USER_NAME"
fi
aws iam attach-user-policy --user-name "$USER_NAME" \
  --policy-arn arn:aws:iam::aws:policy/AdministratorAccess

# An IAM user can hold two keys; make room for the new one.
COUNT=$(aws iam list-access-keys --user-name "$USER_NAME" --query 'length(AccessKeyMetadata)' --output text)
if [ "$COUNT" -ge 2 ]; then
  OLD=$(aws iam list-access-keys --user-name "$USER_NAME" \
    --query 'sort_by(AccessKeyMetadata,&CreateDate)[0].AccessKeyId' --output text)
  aws iam delete-access-key --user-name "$USER_NAME" --access-key-id "$OLD"
  echo "deleted oldest key $OLD"
fi

KEY_JSON=$(aws iam create-access-key --user-name "$USER_NAME" --output json)
KEY_ID=$(jq -r .AccessKey.AccessKeyId <<<"$KEY_JSON")
SECRET=$(jq -r .AccessKey.SecretAccessKey <<<"$KEY_JSON")

if command -v gh >/dev/null 2>&1 && gh auth status >/dev/null 2>&1; then
  gh secret set AWS_ACCESS_KEY_ID --repo "$REPO" --body "$KEY_ID"
  gh secret set AWS_SECRET_ACCESS_KEY --repo "$REPO" --body "$SECRET"
  gh variable set AWS_REGION --repo "$REPO" --body "${AWS_REGION:-ap-south-1}"
  echo "stored AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY / AWS_REGION in $REPO (key $KEY_ID)"
else
  echo "GitHub CLI not available. Add these as repository SECRETS (shown once):"
  echo "  AWS_ACCESS_KEY_ID=$KEY_ID"
  echo "  AWS_SECRET_ACCESS_KEY=$SECRET"
  echo "and a repository VARIABLE AWS_REGION=${AWS_REGION:-ap-south-1}"
fi
