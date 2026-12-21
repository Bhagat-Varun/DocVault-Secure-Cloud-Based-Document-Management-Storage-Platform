# DocVault – Setup guide (AWS, step by step)

Follow the steps **in order**. Each step says what to type, what you should see, and what to
do if it fails. Steps 1–14 are done **once from your computer**. After that, GitHub Actions
deploys every code change for you.

Some things are **not** created by Terraform and are done by hand instead, because the domain's DNS
is at GoDaddy: **Amazon SES** and its **SMTP credentials** (step 5), the **Amplify custom domain**
(step 12), and the **AWS Certificate Manager certificate + 3 DNS records** that publish `admin.` and
`grafana.` (step 13.2). Everything else is Terraform.

**Order matters.** A certificate cannot be validated before it is requested, and a host name cannot
point at a load balancer before the load balancer exists. So each part is created first, and its
GoDaddy records are added after you can read the values from AWS. Nothing is blocked on the domain:
the site runs on the Amplify URL and the admin tools run on the tunnel until you get to it.

> **Already applied an older revision of this project against your account?** Do
> **Appendix A first**, then continue from step 10.

Example values (replace with yours):

| Item | Example |
|---|---|
| AWS region | `ap-south-1` (Mumbai) |
| AWS account id | `123456789012` |
| GitHub repo | `YOUR-USERNAME/docvault-old` |
| Your email | `aryan@gmail.com` |
| Image tag | `a1b2c3d4e5f6` |

---

## 0. What you are building (read once)

```
 PUBLIC                                      PRIVATE (no internet, no public address)
 ──────                                      ─────────────────────────────────────────
 Users → Amplify ─┬─ website (React build)   ECS Fargate containers:
                  └─ /api/* → API Gateway →    user-service · document-service
                               VPC Link →       content-service
                               internal ALB     admin-service   (admin API, NOT on the load balancer)
                                                admin-web       (admin console: nginx + React)
                                                grafana         (dashboards over AMP)
                                                + a Prometheus agent sidecar in every API task
                                              Aurora MySQL · ElastiCache Redis · S3 (encrypted)

 Admins → admin load balancer ─┬─ admin.docvaultsecure.in    → admin-web
         (public, step 13.2)   └─ grafana.docvaultsecure.in  → grafana

 Created by hand: GoDaddy DNS → SES identity + SMTP user (step 5) · Amplify custom domain (step 12)
                  · ACM certificate for admin./grafana. + 3 records (step 13.2). No WAF.

 Outbound only: private subnets → ONE NAT gateway → internet gateway (image pulls, logs,
                secrets, SES, S3, AMP). No VPC endpoints.

 Metrics: every API task → 127.0.0.1:8000/metrics → Prometheus agent → Amazon Managed
          Prometheus (SigV4, task role) → Grafana.

 You (admin) ── scripts/admin-tunnel.sh ── AWS Session Manager ── tiny private server ── admin-web
```

**Scaling:** every service runs **one task** while the stack is quiet. ECS starts another task
as soon as the average CPU passes **70%** (or memory passes 80%) and removes one after five quiet
minutes, up to **4 tasks per service**. The API services take Spot capacity first and fall back
to on-demand; `admin-service` stays on-demand so the console never loses its only task.

| Part | Where it runs | How you reach it |
|---|---|---|
| **User website** | **Amplify** (the only Amplify app) | `https://main.dxxxx.amplifyapp.com`, then your own domain (step 12) |
| User / document / content APIs | ECS containers | through the website's `/api/*` |
| **Admin console** (screens) | ECS container `admin-web` | private tunnel → `http://localhost:8443`, or `https://admin.<domain>` after step 13.2 |
| Admin API | ECS container `admin-service` | only from `admin-web` |
| **Grafana** | ECS container `grafana` | private tunnel → `http://localhost:8443/grafana/`, or `https://grafana.<domain>/grafana/` after step 13.2 |
| **Prometheus** | sidecar in every API task, remote-writes to Amazon Managed Prometheus | seen in Grafana |

The admin console and Grafana have **no public address at all** until you ask for one. You open a
tunnel from your computer with one command (step 13.1), and optionally put them on their own
subdomains with a second load balancer that Terraform creates (step 13.2). In both cases nobody can
reach them without a password, and the APIs are unaffected either way.

**There is no CloudFront distribution of your own.** Amplify serves the site and proxies
`/api/*` to the HTTP API, so website and API share one origin (first-party cookies, no CORS).
Nothing here needs an account "verified for CloudFront", and there is no WAF to pay for.

**The first boot creates the database.** `backend/mysql.sql` is copied into every API image as
`/srv/schema.sql`. The first task that reaches Aurora applies it (45 tables plus the seed
content, plans and admin roles) under a MySQL advisory lock and writes a `schema_ready` marker;
every later start, on every service and replica, returns immediately. There is no migration
image, no migration task and no `run-migrations.sh`: start the services and the schema appears.
The services connect as the cluster's **master user**, whose password is the RDS-managed secret.

**Local development** is the same stack minus AWS: `docker compose up` runs the four APIs, both
frontends, MySQL (seeded from `backend/mysql.sql`) and Redis, with `AVATAR_BACKEND=local`,
`STORAGE_BACKEND=local` and `TRUSTED_PROXY_HOPS` unset (no proxy in front of uvicorn).

**DNS is not in AWS.** The domain is registered at **GoDaddy** and its DNS stays there, so there
is no Route 53 hosted zone: SES records (step 5) and the Amplify custom domain (step 12) are
added by hand in the GoDaddy DNS panel. Terraform only stores the SMTP credentials you paste in.
The site works on the Amplify URL before the domain is connected, so nothing is blocked on it.

**Rough cost:** about **USD 439/month ≈ USD 0.60/hour** with the settings in `terraform.tfvars`
(Aurora is the largest part at ≈ USD 215, then Fargate ≈ USD 104, then the load balancer, the NAT
gateway and its public IPv4 at ≈ USD 62, plus ≈ USD 58 for Redis, the bastion and the monthly storage,
key, alarm and log lines). A second Aurora instance adds ≈ USD 215/month, and step
13.2 adds ≈ USD 25/month (load balancer + its public IPv4 addresses) — leave `admin_ingress_domain = ""` to skip
it. **`COST.md` breaks every service down, per hour and per month**; use the cheaper settings in
Appendix C and **delete everything when you stop**.

> **Honest note:** Terraform is checked with `fmt`/`validate` and the resource graph, but it has
> not been applied where these files were written. The first `plan` may still show a small error.
> That is why step 9 runs `plan` before `apply`.

---

## 1. Install the tools

You need: **AWS CLI v2, Session Manager plugin, Terraform (1.10+), Docker Desktop, jq, git, Node.js 20+, GitHub CLI (gh)**.

**Which terminal?** Use **Git Bash** or **WSL (Ubuntu)**. The scripts are *bash* scripts and do
**not** work in PowerShell. (An MSYS2 "UCRT64" shell also works.)

| Tool | Windows (PowerShell, then reopen the terminal) | macOS / Ubuntu |
|---|---|---|
| AWS CLI | `winget install Amazon.AWSCLI` | `brew install awscli` / AWS website |
| Terraform | `winget install Hashicorp.Terraform` | `brew install terraform` |
| Docker Desktop | `winget install Docker.DockerDesktop` (then start it) | Docker website |
| jq | `winget install jqlang.jq` (MSYS2: `pacman -S mingw-w64-ucrt-x86_64-jq`) | `brew install jq` / `sudo apt install jq` |
| Git | `winget install Git.Git` | `brew install git` |
| Node.js | `winget install OpenJS.NodeJS.LTS` | `brew install node` |
| GitHub CLI | `winget install GitHub.cli` | `brew install gh` |
| **Session Manager plugin** | download and run `https://s3.amazonaws.com/session-manager-downloads/plugin/latest/windows/SessionManagerPluginSetup.exe` | `brew install --cask session-manager-plugin` or the AWS download page |

Check (in Git Bash):

```bash
aws --version && terraform -version && docker --version && jq --version && gh --version && node --version
session-manager-plugin          # prints "The Session Manager plugin was installed successfully..."
```

Docker Desktop must be **running** (whale icon in the taskbar).

> If `jq` says "not recognized" in PowerShell, you are in the wrong terminal. Open **Git Bash**.

---

## 2. Create an AWS admin user and log in from your computer

1. AWS console → **IAM → Users → Create user** → name `my-admin`.
2. **Attach policies directly** → tick **AdministratorAccess** → create.
3. Open the user → **Security credentials → Create access key → Command Line Interface (CLI)**. Copy both values (shown once).
4. In Git Bash:

```bash
aws configure
# AWS Access Key ID:     AKIA................
# AWS Secret Access Key: ****************************************
# Default region name:   ap-south-1
# Default output format: json

aws sts get-caller-identity
# { "Account": "123456789012", "Arn": "arn:aws:iam::123456789012:user/my-admin" }
```

Done when you see your account number.

---

## 3. Put the project in GitHub

```bash
cd "/d/Docvault-production (1)/docvault"   # your project folder (keep the quotes if it has spaces)
gh auth login                                  # GitHub.com → HTTPS → login with browser
git init -b main                               # skip if it already is a git repo with a commit
git add -A && git commit -m "Initial commit"
gh repo create YOUR-USERNAME/docvault-old --private --source=. --push
```

> The scripts use the git commit id as the image tag, so the folder **must be a git repo with at
> least one commit**. If it already is one, just commit everything.

---

## 4. Choose your settings

The template is `iac/terraform.tfvars.example`. Copy it, then change only the two email lines:

```bash
cd iac
cp terraform.tfvars.example terraform.tfvars
```

```hcl
alarm_email    = "aryan@gmail.com"              # gets alarm emails
admin_email    = "aryan@gmail.com"              # = your admin LOGIN, and the fallback sender
ses_from_email = "no-reply@docvaultsecure.in"   # sender on the domain you verify in step 5
support_email  = "support@docvaultsecure.in"    # reply-to shown to users
app_public_url = ""                             # filled in at step 12, once the domain answers
image_tag      = "bootstrap"
```

Leave `smtp_username` and `smtp_password` empty for now: step 5 fills them in **before** the first
`apply` in step 9 (the tasks would otherwise boot without email).

What Terraform generates by itself into Secrets Manager: the JWT secret, the document encryption
key, the admin bootstrap password, the Redis auth token and the Grafana password. What it does
**not** generate is Amazon SES: that is created by hand in step 5, and its two SMTP values are the
only credentials that belong in `terraform.tfvars`. The file is git-ignored – never commit it – and
the state bucket stores it encrypted.

Check the database version exists in your region:

```bash
aws rds describe-db-engine-versions --engine aurora-mysql \
  --query 'DBEngineVersions[?starts_with(EngineVersion,`8.0.mysql_aurora.3`)].EngineVersion' --output text
```

If the version `aurora_engine_version` in `iac/variables.tf` is not in that list, put one from the
list there.

---

## 5. Email: Amazon SES, created by hand (before the first apply)

Sign-in codes, password resets and document-expiry reminders go out through **Amazon SES** over
SMTP on port 587.

SES is deliberately **not** in the Terraform stack. Your domain's DNS is at GoDaddy, where Terraform
cannot add the records SES needs, and the SMTP password is displayed exactly once and can never be
read back – so there is nothing worth importing. You create SES once here; Terraform only stores
the two values you copy out of it.

Everything below is in the **AWS console, region `ap-south-1` (Mumbai)**. The identity and the SMTP
endpoint are regional, and the tasks send to `email-smtp.ap-south-1.amazonaws.com`; the SMTP user is
an ordinary IAM user, but its password only works in the region where it was created.

### 5.1 Is a subdomain required? (read once)

**No new domain or subdomain has to be bought or delegated.** `docvaultsecure.in` is already yours;
SES only asks for a handful of DNS records inside it. Three names are involved, and one of them is
already a subdomain:

| Name | What it is | In this setup |
|---|---|---|
| **Identity** | what SES verifies and signs with DKIM | `docvaultsecure.in` (the apex) |
| **MAIL FROM** | the envelope sender used for bounces, and where SPF passes | `bounce.docvaultsecure.in` |
| **DMARC** | policy that tells mailboxes what to do with forged mail | `_dmarc.docvaultsecure.in` |

So `bounce.` already gives you the isolation people mean by "use a subdomain", while users see the
clean address `no-reply@docvaultsecure.in`. That is the recommended shape for a single product, and
it is what the rest of this guide assumes.

Verify a **subdomain identity** instead (e.g. `mail.docvaultsecure.in`) only if you want the sending
reputation kept apart from the domain your website runs on – typical when the same domain also sends
marketing or hosts another product. Then the sender becomes `no-reply@mail.docvaultsecure.in`, MAIL
FROM should be `bounce.mail.docvaultsecure.in`, and every record below moves one level down
(`_amazonses.mail`, `<token>._domainkey.mail`, ...). Nothing in this project changes except
`ses_from_email`.

### 5.2 Verify the domain

1. Console → **Amazon SES** → **Identities** → **Create identity**.
2. Identity type **Domain**, name `docvaultsecure.in`, leave **Easy DKIM** on (`RSA_2048`) →
   **Create identity**.
3. Open the identity. Two places matter:
   - **Authentication** lists three **DKIM** CNAME records.
   - The summary shows the **verification** TXT record (`_amazonses`).
   Copy their values into 5.3.
4. Still on the identity page → **Custom MAIL FROM domain** → **Edit** →
   `bounce.docvaultsecure.in`, behaviour on MX failure *Use default MAIL FROM domain* → **Save**.
   SES then expects the MX and SPF records in 5.3.

### 5.3 Add the records at GoDaddy

GoDaddy → **My Products → Domains → docvaultsecure.in → DNS → Add New Record**. GoDaddy appends the
domain itself, so type only the short label; TTL `600` (or the default 1 hour).

| Purpose | Type | Name | Value |
|---|---|---|---|
| Domain verification | `TXT` | `_amazonses` | the 43-character token SES shows |
| DKIM #1 | `CNAME` | `<token1>._domainkey` | `<token1>.dkim.amazonses.com` |
| DKIM #2 | `CNAME` | `<token2>._domainkey` | `<token2>.dkim.amazonses.com` |
| DKIM #3 | `CNAME` | `<token3>._domainkey` | `<token3>.dkim.amazonses.com` |
| Bounce MX | `MX` | `bounce` | priority `10`, value `feedback-smtp.ap-south-1.amazonses.com` |
| Bounce SPF | `TXT` | `bounce` | `v=spf1 include:amazonses.com ~all` |
| DMARC | `TXT` | `_dmarc` | `v=DMARC1; p=none; rua=mailto:dmarc@docvaultsecure.in; adkim=r; aspf=r` |

Notes:

- The MX record has **two fields in GoDaddy's dialog**: the priority (`10`) and the value
  (`feedback-smtp.ap-south-1.amazonses.com`). Putting `10 …` into the value field is the usual mistake
  and SES then reports the MAIL FROM as unverified.
- The DKIM/DMARC/verification values are **single strings**: GoDaddy must not split the 43-character
  `_amazonses` token into chunks, and the TXT field takes the text **without quotes** (GoDaddy adds them).
- If a record with the same name already exists (GoDaddy sometimes pre-creates `_dmarc` on newer
  domains), **edit that record** instead of adding a second one - two TXT records at the same name make
  the DMARC/SPF check fail.
- Do **not** add an SPF record for SES at the apex: SPF is evaluated on the MAIL FROM domain, and a
  wrong apex SPF would break every other sender on the domain (including GoDaddy's own mail).
- DMARC starts at `p=none` so nothing is rejected while you look at the reports. After a week or two
  of clean reports, change it to `p=quarantine`. DKIM is aligned (the signing domain equals the From
  domain), so quarantine is safe.
- `dmarc@docvaultsecure.in` must accept mail: a GoDaddy forwarding rule to your inbox is enough.

Check it from Git Bash (each line must print a value, and the two AWS calls must print `Success`):

```bash
dig +short TXT _amazonses.docvaultsecure.in
dig +short CNAME <token1>._domainkey.docvaultsecure.in
dig +short MX bounce.docvaultsecure.in
dig +short TXT _dmarc.docvaultsecure.in
aws ses get-identity-verification-attributes --identities docvaultsecure.in \
  --query 'VerificationAttributes.*.VerificationStatus' --output text
aws ses get-identity-dkim-attributes --identities docvaultsecure.in \
  --query 'DkimAttributes.*.DkimVerificationStatus' --output text
```

Verification normally takes minutes and can take up to 72 hours. Only email waits for it: steps 6 to
11 work either way.

### 5.4 Leave the sandbox

New accounts can only send to verified addresses (200 messages a day). **SES → Account dashboard →
Request production access**: mail type *Transactional*, website `https://www.docvaultsecure.in`, and a
description such as:

> Transactional email only: six-digit sign-in codes, password resets and document-expiry reminders to
> registered users who signed up themselves. No marketing. Hard bounces and complaints are watched in
> the SES reputation dashboard and the address is blocked in the application.

Approval is usually minutes to about a day. While you wait, add `admin_email` (and any test address)
with **Identities → Create identity → Email address** so you already receive mail in the sandbox.

### 5.5 Create the SMTP credentials

**SES → SMTP settings → Create SMTP credentials** → IAM user name `docvault-prod-ses-smtp` →
**Create user**. AWS creates an IAM user whose only permission is sending through SES and shows:

```
SMTP endpoint    email-smtp.ap-south-1.amazonaws.com
SMTP username    AKIA...
SMTP password    B...
```

**Download the CSV** – the password is never shown again. Put the two values in
`iac/terraform.tfvars`:

```hcl
smtp_username = "AKIA..."
smtp_password = "B..."
```

Test them before touching Terraform:

```bash
python - <<'PY'
import smtplib
s = smtplib.SMTP("email-smtp.ap-south-1.amazonaws.com", 587, timeout=20)
s.starttls()
s.login("AKIA...", "B...")                # the two values above
s.sendmail("no-reply@docvaultsecure.in", "you@example.com",
           "Subject: DocVault SES test\n\nIf you read this, SMTP works.")
print("sent")
PY
```

- `SMTPAuthenticationError` → the pair is wrong. These are **not** an access key + secret, and they
  are created per region.
- `MessageRejected: Email address is not verified` → you are still in the sandbox and this recipient
  is not verified (5.4).

### 5.6 What Terraform does with them (and why there is no `terraform import`)

The `apply` in step 9 writes the pair into the secret `docvault/prod/smtp`; the task definitions read
`SMTP_USERNAME` / `SMTP_PASSWORD` from it (`valueFrom`), so no password ever appears in a task
definition. To rotate later: create a second SMTP user, put the new pair in `terraform.tfvars`,
`terraform apply`, run **Deploy backend** so the tasks restart, then delete the old IAM user.

`terraform import` is deliberately not used: the identity, its DKIM tokens and the IAM user exist
outside Terraform **by design** (their records live at GoDaddy, where Terraform cannot write), and
the SMTP password cannot be imported at all. Importing half of it would have `terraform apply` fight
your manual edits and `terraform destroy` fail on resources it never created. The rule is simple:
**SES is hand-made, and only its two credentials are Terraform input** – like any other API key.
That is also why `terraform state` holds no SES resources: the only email entries there are the
sender address passed to the task definition and the secret that stores the credentials.

Finally, the tasks reach SES on port 587 **out through the NAT gateway**, like any other AWS API, so
email needs no security group rule, no VPC endpoint and no extra subnet.

---

## 6. Create the Terraform state bucket (one time)

```bash
cd iac/backend
terraform init
terraform apply                      # type: yes
terraform output -raw state_bucket_name    # docvault-terraform-state-123456789012
cd ../..
```

Write down the bucket name.

---

## 7. Create the image registries (phase A)

Containers need images, and images need a registry first.

```bash
cd iac
terraform init -backend-config="bucket=docvault-terraform-state-392202704284"   # YOUR bucket name

terraform apply -var-file=terraform.tfvars -target=module.ecr                     # type: yes
cd ..
```

Terraform ends with *"Warning: Applied changes may be incomplete … -target"*. **That is normal and
safe**: only the registries and the KMS key that encrypts them were created on purpose.

---

## 8. Build and upload ALL images (10–20 minutes the first time)

This builds **7 images**: the 4 API services, **admin-web** (admin console), **grafana**, and the
**Prometheus agent sidecar**.

```bash
TAG=$(scripts/bootstrap-images.sh | tail -1)
echo $TAG                       # a1b2c3d4e5f6
```

You can run it again safely: images that are already uploaded are skipped.

> **New terminal later?** `TAG` is forgotten. Get it back with
> `TAG=$(git rev-parse --short=12 HEAD)` or, after step 9,
> `TAG=$(grep '^image_tag' iac/terraform.tfvars | cut -d'"' -f2)`.

---

## 9. Build everything else (phase B) – 25–35 minutes

```bash
cd iac
terraform fmt -recursive ../ >/dev/null          # tidies formatting (optional)
terraform plan -var-file=terraform.tfvars -var image_tag=$TAG -out=tfplan
```

The last lines should say `Plan: NN to add, 0 to change, 0 to destroy.`
The plan contains the VPC, **one internet gateway, two public subnets and one NAT gateway** (for
outbound traffic), the private subnets, Aurora, Redis, the internal load balancer, the HTTP API +
VPC link, the ECS cluster and services, the Prometheus sidecar in every API task, the Amazon
Managed Prometheus workspace, the Grafana container, Amplify and the bastion.

It does **not** contain CloudFront, WAF, VPC endpoints, SES or anything in `us-east-1`: email is
created by hand in step 5, and the site's certificate belongs to Amplify. If the plan does contain
them, you are running an older copy of `iac/` – copy these files over yours.

**No certificate is ever in the plan.** ACM certificates are requested, validated and renewed by hand
(step 13.2), because their DNS records live at GoDaddy.

If `admin_ingress_domain` **and** `admin_ingress_certificate_arn` are both set in `terraform.tfvars`,
the plan also contains the **second (public) admin load balancer**, its two target groups, the HTTPS
listener that uses that certificate and the `:80` redirect. With either value empty (the shipped
state: the ARN is `""` until step 13.2) **none of it is created** — no load balancer, no target groups,
no cost.

If you see **Error**, copy the message: it names the file and line (see Appendix B).

```bash
terraform apply tfplan   # terraform apply -parallelism=2 tfplan
cd ../..
```

Rules while it runs: **do not press Ctrl+C**, do not open a second terminal running Terraform, and
keep your laptop awake (Aurora alone takes ~11 minutes; the NAT gateway adds ~2). Then save the tag
in the settings:

```bash
sed -i "s/^image_tag .*/image_tag = \"$TAG\"/" iac/terraform.tfvars
git add -A && git commit -m "Set image tag" && git push
```

On macOS use `sed -i ''` instead of `sed -i`.

Expect: in the AWS console, **ECS → Clusters → docvault-prod-cluster** shows **6 services**. Some
may show *failing/restarting* for the first minute – that is normal (the cluster is still creating
its first tables, see step 10).

> If a service cannot pull its image, the tasks are not reaching the internet. Check
> **VPC → Route tables → docvault-prod-private** has a `0.0.0.0/0` route to the NAT gateway, and
> **VPC → NAT gateways** shows it *Available*.

---

## 10. Start everything (the services create the database themselves)

There is **no migration task, no `db-migrate` image and no `run-migrations.sh`**. Every API image
carries `/srv/schema.sql` (a copy of `backend/mysql.sql`). The first task that reaches Aurora
applies it, records a `schema_ready` marker, and every later task finds the schema already there.
A MySQL advisory lock keeps tasks that start at the same time from racing, so it is safe to run the
whole stack – or restart it – at any time.

```bash
for s in user-service document-service content-service admin-service admin-web grafana; do
  scripts/deploy-service.sh $s $TAG
done
# each ends with: <service> is healthy on a1b2c3d4e5f6
```

Watch it happen (the first line appears about a minute after the first task starts):

```bash
aws logs tail /docvault/prod/admin-service --since 10m --follow
# database schema applied (NNN statements)
# admin bootstrap complete
```

`admin-service` bootstraps in a **background thread** and retries every 10 s, so a slow or briefly
unavailable database never puts the task in a restart loop (its `/healthz` answers immediately and
`/health` reports the database state). The same split keeps a database failover from making the load
balancer mark every task unhealthy.

The services connect with the cluster's **master user** (`dbadmin`); its password comes from the
RDS-managed secret Terraform created. There is no second database user to create.

> Keeping your own database dump? Restore it **before** the first service start, or into a running
> stack, whenever you like: the bootstrap only creates tables and seed rows that are missing, so it
> never overwrites your data.

---

## 11. Publish the website (Amplify)

```bash
APP=$(cd iac && terraform output -raw app_url)
echo $APP                       # https://main.d1234abcd.amplifyapp.com

(cd frontend && npm ci && npm run build)
scripts/deploy-frontend.sh frontend/dist first
scripts/smoke-test.sh "$APP"
# ok SPA index (200) · ok content-service via API (200) · ok user-service via API (200)
# ok admin API is NOT public (403) · smoke test passed
```

The `/api/*` calls in that smoke test prove the Amplify rewrite reaches API Gateway, which reaches
the internal load balancer. Open `$APP` in your browser: you see the DocVault home page.

Only the **user website** is on Amplify. The admin console was already deployed in step 10 as a
container. The site answers on the Amplify URL for now; it gets your own domain in **step 12**.

---

## 12. Connect your domain to the website (GoDaddy → Amplify)

The website runs on the Amplify app from step 11. Amplify issues and renews its own certificate, so
nothing is created in AWS for this: you point DNS at Amplify and it takes over.

**Prerequisite:** step 11 finished and **Amplify → Hosting → Deployments** shows branch `main` with a
`SUCCEED` deployment – the domain screen only lists environments that have deployed once.

### 12.0 Pre-flight: five checks in the GoDaddy panel

Every domain problem in this guide is one of these five. Check them **before** adding anything:

| # | Check | How | Must be |
|---|---|---|---|
| 1 | The zone really is at GoDaddy | `dig +short NS docvaultsecure.in` | `ns…domaincontrol.com`. If it shows another provider, that provider's panel is where the records go. |
| 2 | No parked/website record on `www` | GoDaddy DNS list | nothing at `www` yet (delete GoDaddy's `CNAME`/`A` to their parked page or Website Builder) |
| 3 | No wildcard record | no row with name `*` | a `*` answers for every name you have not created, including typos, and hides the real error |
| 4 | Nothing already on `admin` / `grafana` | GoDaddy DNS list | empty. A `CNAME` cannot share its name with any other record |
| 5 | TTL of new records | the "TTL" field | `600` while you set this up, so a typo can be corrected in 10 minutes instead of an hour |

And two rules for the whole domain:

- **Only one `v=spf1` TXT per name.** If GoDaddy already has one at the apex (it often does), do not add a
  second one anywhere – two SPF records fail every check that reads them.
- **GoDaddy forwarding is only for the apex → `www`**, and the dialog has a **"Forward www"** tick box
  that is **on by default**: untick it, or GoDaddy replaces the Amplify `www` CNAME and the site stops
  loading. This single setting accounts for most "Amplify never becomes Available" reports.

### 12.1 Why `www.` and not the bare domain

DNS does not allow a `CNAME` at the zone apex (`docvaultsecure.in` itself), and GoDaddy does not offer
`ALIAS`/`ANAME` or CNAME flattening. Amplify only hands out a CNAME target, so:

- **`www.docvaultsecure.in`** is the site (CNAME → Amplify/CloudFront).
- **`docvaultsecure.in`** permanently redirects to `https://www.docvaultsecure.in` (GoDaddy
  forwarding). People who type the short address still land on the site.

That is the standard GoDaddy setup and the address `app_public_url` uses. (Alternative: move DNS to
Route 53 or another provider with ALIAS support – not needed, and it would move the SES records of
step 5 as well.)

### 12.2 Add the domain in Amplify

1. Console → **AWS Amplify** → app `docvault-prod-web` → **Hosting → Custom domains → Add domain**.
2. Enter `docvaultsecure.in` → **Select domain**. Amplify sees no Route 53 zone and asks how DNS is
   managed: choose **Manually managed (external DNS)** → **Configure domain**.
3. In the subdomain list keep **`www`** and **untick the bare domain** (it cannot validate at GoDaddy;
   the redirect covers it) → **Save**.
4. Amplify now lists the records to create, for example:
   - `_<hash>.docvaultsecure.in` → CNAME `_<hash>.acm-validations.aws` (certificate)
   - `www` → CNAME `dxxxxxxxxxxxxx.cloudfront.net` (traffic)

### 12.3 Add them at GoDaddy

GoDaddy → **Domains → docvaultsecure.in → DNS**:

1. **Delete** GoDaddy's default `www` record (the `CNAME`/`A` pointing at the parked page), otherwise
   GoDaddy keeps answering for `www` and Amplify never takes over.
2. **Add New Record → CNAME**, name `_<hash>` (only the label – GoDaddy appends
   `.docvaultsecure.in`), value `_<hash>.acm-validations.aws`.
3. **Add New Record → CNAME**, name `www`, value the `dxxx.cloudfront.net` host from Amplify (no
   `https://`, no trailing dot).
4. **Apex redirect:** **Domain settings → Forwarding → Add forwarding** →
   `https://www.docvaultsecure.in`, **Permanent (301)**, **Forward only**, and **untick "Forward www"**
   (step 12.0). The dialog writes an `A` record for the apex – that is expected and it is the only record
   at `@`; never add a second `A` or a `CNAME` there.

> GoDaddy's Website Builder / parked page must be **disconnected** from the domain, not just its record
> deleted: while it is active it can recreate the `www` record after you fixed it, and the site then
> flips between Amplify and the parked page.

Wait for Amplify to move from *Pending verification* to **Available** (10–30 minutes, occasionally a
few hours), then check:

```bash
dig +short CNAME www.docvaultsecure.in                 # dxxx.cloudfront.net
dig +short CNAME _<hash>.docvaultsecure.in             # _<hash>.acm-validations.aws
curl -sI https://www.docvaultsecure.in | head -1       # HTTP/2 200
curl -sI http://docvaultsecure.in | grep -i '^location'  # https://www.docvaultsecure.in/
curl -s -o /dev/null -w '%{http_code}\n' https://www.docvaultsecure.in/api/content/navigation
```

The last line must print `200`: it proves the Amplify `/api/*` rewrite still reaches API Gateway
under the new host name.

### 12.4 Tell the application its public address

**One base URL, five readers.** `app_public_url` is the only place the site's public address is
defined, and everything that builds a link reads it from there – so a typo shows up in all five at
once, which is why Terraform now refuses a value without a scheme:

| Reader | How it gets the value | What breaks if it is wrong |
|---|---|---|
| Email links (sign-in, password reset, expiry reminders) | `FRONTEND_BASE_URL` in the task definition | every link in every email points at the wrong host |
| CORS on the four APIs | `CORS_ORIGINS` | browser calls from the real site are refused |
| Admin console links ("open site") | `PUBLIC_APP_URL`, baked as `__PUBLIC_APP_URL__` and replaced by the container entrypoint | the console's links go to a dead address |
| The four deploy/rollback workflows | SSM `/docvault/prod/urls/app` | the deploy smoke test checks a host that does not answer → **the pipeline fails and rolls back** |
| Emails' reply-to / support | `support_email` (defaults to the SES sender) | replies bounce |

Until now it is the Amplify URL:

```hcl
# iac/terraform.tfvars
app_public_url = "https://www.docvaultsecure.in"   # scheme included; no path
```

Set it **only after** the checks in 12.3 pass: the deploy workflows smoke-test exactly this URL
(`/`, `/api/content/navigation`, `/api/auth/me`, and a 403 on `/api/admin/*`), so a domain that still
answers with a parked page or a certificate error fails every deploy from then on – with an automatic
rollback, which is confusing because the code was fine.

Then apply, which registers new task definitions carrying the new address, and **run Deploy backend**:
the ECS services deliberately ignore `task_definition` changes (CI owns the running revision), so the
running tasks only pick up `app_public_url` when the pipeline – or
`scripts/deploy-service.sh <service> $TAG` – rolls them.

```bash
cd iac && terraform apply -var-file=terraform.tfvars && cd ..
# (terraform.tfvars already holds the current image_tag from step 9, so no $TAG is needed here)
# Actions → Deploy backend → Run workflow   (it also smoke-tests the release)
```

(The **Infrastructure** workflow does the same apply after your approval.) Also run **Deploy website**
once so its own check uses the new host. From then on, a sign-in email links to
`https://www.docvaultsecure.in`.

### 12.5 Keeping it healthy

- Leave the `www` CNAME pointed at Amplify: Amplify renews the certificate as long as it resolves.
- Never put the step-5 SES records on `www` – they belong on the apex, `bounce` and `_dmarc`.
- This step is about the website only. `admin.` and `grafana.` are a different load balancer and a
  different step (13.2), and they never touch the `www` record.

### 12.6 Can this be done *before* the first apply?

No, and trying is what usually wastes an afternoon. Every record Amplify asks for is generated per
app:

| Record you want to add | Why it has to wait |
|---|---|
| `www` → `dxxx.cloudfront.net` | Amplify creates that host name when the app is created (step 9), and it changes if the app is ever re-created. |
| `_<hash>` → `_<hash>.acm-validations.aws` | The hash belongs to the certificate Amplify requests for *this* app. |
| `admin.` / `grafana.` → `…elb.amazonaws.com` | The load balancer only exists after the apply in step 13.2, and that apply needs the certificate ARN. |
| `_<hash>` for `*.docvaultsecure.in` | ACM prints the validation record only after you request the certificate (13.2, step 1). |

Guessing the values early only leaves records at GoDaddy that nothing will ever answer for. The order
in this guide is therefore fixed: **apply → read the values from AWS → add the records at GoDaddy →
verify → apply again with the real address**. Nothing is blocked while you do it, because the site
works on the Amplify URL and the admin tools work on the tunnel.

The one thing that *is* done early is step 5: the SES records live on the apex, `bounce` and `_dmarc`,
never change, and are needed before the first sign-in email.

> Want DNS inside Terraform? The only clean way is to move the zone to **Route 53** (about USD
> 0.50/month) and let Terraform create the alias and validation records. That also means recreating
> the step-5 SES records there. This stack deliberately does not do it, because it would either fail
> or silently drift while the zone is at GoDaddy.

### 12.7 The whole zone at the end (all three steps together)

When steps 5, 12 and 13.2 are done, `docvaultsecure.in` holds exactly these records. Print this page
and tick them off – every value below is copied from AWS, never invented:

| Name | Type | Value (from) | Added in |
|---|---|---|---|
| `@` | `A` | GoDaddy's forwarding target (created by the forwarding dialog) | 12.3 |
| `_<hash>` | `CNAME` | `_<hash>.acm-validations.aws` (Amplify) | 12.3 |
| `www` | `CNAME` | `dxxxxxxxx.cloudfront.net` (Amplify) | 12.3 |
| `_amazonses` | `TXT` | the 43-character identity token (SES) | 5.3 |
| `<token1>._domainkey` | `CNAME` | `<token1>.dkim.amazonses.com` | 5.3 |
| `<token2>._domainkey` | `CNAME` | `<token2>.dkim.amazonses.com` | 5.3 |
| `<token3>._domainkey` | `CNAME` | `<token3>.dkim.amazonses.com` | 5.3 |
| `bounce` | `MX` (10) | `feedback-smtp.ap-south-1.amazonses.com` | 5.3 |
| `bounce` | `TXT` | `v=spf1 include:amazonses.com ~all` | 5.3 |
| `_dmarc` | `TXT` | `v=DMARC1; p=none; rua=mailto:dmarc@docvaultsecure.in; adkim=r; aspf=r` | 5.3 |
| `_<hash>` | `CNAME` | `_<hash>.acm-validations.aws` (ACM, wildcard) | 13.2 |
| `admin` | `CNAME` | `docvault-prod-admin-alb-…elb.amazonaws.com` | 13.2 |
| `grafana` | `CNAME` | the same load balancer name | 13.2 |

Nothing else. In particular: no wildcard `*`, no second apex record, no `mail`, no `smtp`, and no
`CNAME` at `www` pointing anywhere but CloudFront.

**Check the zone in one command block** (empty lines are the problem, not the ones that answer):

```bash
dig +short NS    docvaultsecure.in
dig +short CNAME www.docvaultsecure.in
dig +short CNAME admin.docvaultsecure.in
dig +short CNAME grafana.docvaultsecure.in
dig +short TXT   _amazonses.docvaultsecure.in
dig +short TXT   _dmarc.docvaultsecure.in
dig +short MX    bounce.docvaultsecure.in
dig +short TXT   bounce.docvaultsecure.in
```

**Why each "it doesn't work" case is one of these:**

- **`www` shows GoDaddy's IP or a parked page** – the parked record is still there, or "Forward www"
  re-created it (12.0).
- **`admin` / `grafana` time out** – the record points at the load balancer but no listeners exist
  (`admin_ingress_certificate_arn` is still empty), or the record is a redirect instead of a `CNAME`.
- **`admin` / `grafana` show a plain `404 Not found`** – traffic arrived at the load balancer without the
  host name (GoDaddy forwarding), so no host rule matched.
- **The certificate never becomes Issued** – the `_<hash>` validation record is missing, was entered
  with `.docvaultsecure.in` appended twice, or has `https://` in the value.
- **Email stops working after this step** – an `MX` or `TXT` was added at the apex, or a second `v=spf1`
  was created. SES uses `bounce` for returning mail and DKIM for signing; the apex SPF is untouched.

### 12.8 HTTPS end to end – what is already enforced, and how to prove it

The site is now a **secure origin** (`https://www.docvaultsecure.in`), and nothing about that has to be
switched on in a console: it is wired into the image, the task definition and the two load balancers.
This is the whole picture, then the commands that prove it.

| What | Where it is set | Effect |
|---|---|---|
| TLS on the website | Amplify's own managed certificate (renewed automatically while the `www` CNAME exists) | `https://www.…` only; an `http://` request is redirected to `https://` |
| TLS on the admin tools | your hand-made ACM certificate on the admin load balancer (13.2) | `https://admin.…` and `https://grafana.…`; port 80 answers with a 301 to 443 |
| The API | reached as `/api/*` **on the same origin** (Amplify rewrite → API Gateway → internal ALB) | inherits the site's TLS: no second host, no CORS, no mixed content. The frontend calls are relative (`${API_BASE}/api/...` with an empty base) |
| Session cookie | `SESSION_COOKIE_SECURE=true`, `SameSite=Lax`, `HttpOnly` in the ECS task definition | never sent over `http://`, unreadable from JavaScript, not attached to cross-site POSTs |
| HSTS | `HSTS_ENABLED=true` in all four APIs, `add_header` in admin-web's nginx | `max-age=31536000; includeSubDomains`: a browser that has seen one response refuses plain http for the domain **and every subdomain** for a year |
| CSRF | `REQUIRE_CSRF_HEADER=true` plus `SameSite=Lax` | state-changing calls need the app's own header, so a form on another site cannot trigger them |
| Real client IP and scheme | `TRUSTED_PROXY_HOPS=3` (`1` for `admin-service`), `FORWARDED_ALLOW_IPS` = VPC CIDR, nginx forwards `X-Forwarded-For` / `X-Forwarded-Proto` | audit logs record your address instead of the load balancer's, and redirects/links built by the app stay on `https` |
| Residual plain HTTP | **inside the VPC only**: Amplify → API Gateway → internal ALB → task, and admin ALB → task on port 80 | never leaves AWS's private network, and no internet-facing listener offers plain http (80 only redirects) |
| Startup guard | `runtime_security_problems()` in `backend/shared/config.py` | a task **refuses to boot** in production if the cookie is not Secure, the JWT secret is weak, CORS still allows a local origin or storage is not S3 |

Prove it from Git Bash (each line prints what is expected; an empty line is the failure):

```bash
# 1. the site is https, and plain http is sent to https
curl -sI https://www.docvaultsecure.in | head -1                     # HTTP/2 200
curl -sI http://www.docvaultsecure.in  | grep -i '^location'         # location: https://www.docvaultsecure.in/

# 2. the API answers on that same origin (this is what makes mixed content impossible)
curl -s -o /dev/null -w '%{http_code}\n' https://www.docvaultsecure.in/api/content/navigation   # 200

# 3. HSTS is sent by the API (any response of the origin pins the whole domain)
curl -sI https://www.docvaultsecure.in/api/content/navigation | grep -i strict-transport-security
# strict-transport-security: max-age=31536000; includeSubDomains

# 4. the certificate the browser sees (Amplify's; auto-renewed)
openssl s_client -connect www.docvaultsecure.in:443 -servername www.docvaultsecure.in </dev/null 2>/dev/null \
  | openssl x509 -noout -subject -issuer -dates

# 5. old TLS is refused (must print a handshake error, never a certificate)
openssl s_client -connect www.docvaultsecure.in:443 -servername www.docvaultsecure.in -tls1_1 </dev/null | head -2

# 6. the session cookie's flags (after signing in once in the browser, DevTools → Application → Cookies)
#    dv_session  Secure ✓  HttpOnly ✓  SameSite=Lax   (dv_admin_session for the panel)
```

In the browser, on `https://www.docvaultsecure.in`: **no padlock warning**, no “Not secure” text, and the
Network tab shows every request to `/api/…` on the same `https` origin. A mixed-content warning there
means a hard-coded `http://` URL was added to the frontend – the app itself only uses relative paths.

**What this does not cover** (on purpose, and it is in the checklist at step 17): no WAF (13.3), no
mutual TLS, and no HSTS `preload`. Because HSTS carries `includeSubDomains`, do not later add a
subdomain that only answers over plain http – the browser will refuse it for a year. The admin tunnel
(13.1) is `http://localhost:8443`: that traffic never leaves your machine (the loopback interface), and
the console's own token is a Bearer header, so it is not a cookie anybody can replay from another site.

> If the certificate on `www` ever shows as expired, the cause is DNS: Amplify renews it only while the
> `www` CNAME still resolves to the CloudFront host from step 12.2.

---

## 13. Open the admin console and Grafana

Neither container has a public IP: `admin-web` and `grafana` run in the private subnets, and
`admin-service` (the API behind the console) accepts traffic only from `admin-web`. There are two
doors, and you may use both:

| | Address | Needs |
|---|---|---|
| **A. Tunnel** (always available) | `http://localhost:8443` | the bastion and your IAM permissions – nothing else |
| **B. Own subdomains** (Terraform + manual certificate, optional) | `https://admin.docvaultsecure.in/admin/login` and `https://grafana.docvaultsecure.in/grafana/` | a hand-made ACM certificate, the admin load balancer and 3 GoDaddy records |

Do **13.1** first: it needs no DNS and proves the containers are healthy. Do **13.2** when you want
the panel in a browser without keeping a tunnel open.

**Get the first admin password** (generated by Terraform):

```bash
aws secretsmanager get-secret-value --secret-id docvault/prod/app --query SecretString --output text | jq -r .ADMIN_PASSWORD
```

### 13.1 The tunnel (no DNS needed)

**Open the tunnel** (leave this window open while you work):

```bash
scripts/admin-tunnel.sh
# [..] tunnel: http://localhost:8443  ->  admin-web.docvault-prod.internal:80  (Ctrl+C to stop)
# Starting session ... Port 8443 opened ... Waiting for connections...
```

Now in your browser:

- **Admin console:** `http://localhost:8443/admin/login` → email = your `admin_email`, password = the
  one above. **Change it right away.**
- **Grafana:** `http://localhost:8443/grafana/` → user `admin`, password:
  ```bash
  aws secretsmanager get-secret-value --secret-id docvault/prod/grafana --query SecretString --output text | jq -r .GRAFANA_ADMIN_PASSWORD
  ```
  Two dashboards are provisioned into the **DocVault** folder:
  - **DocVault · API services** (Amazon Managed Prometheus): request rate, status mix, p50/p95/p99
    latency, in-flight requests, 5xx/4xx rate, and rate-limit rejections per policy.
  - **DocVault · ECS containers** (CloudWatch Container Insights): tasks running vs desired, per
    service CPU/memory utilisation, container network in/out, and ephemeral disk used/reserved/free.

  Grafana queries Amazon Managed Prometheus and CloudWatch with the task role, and the datasources and
  dashboards are baked into the image, so nothing is downloaded at runtime. The CloudWatch datasource
  needs the `cloudwatch:GetMetricData` permission added to the Grafana task role, so apply
  `iac/` (**Infrastructure** workflow) before the second dashboard can draw.

Close the tunnel with **Ctrl+C**. If it says the server is not "Online" yet, wait 2–3 minutes and run
it again (the bastion reaches Session Manager through the NAT gateway).

**Let another admin use the tunnel:** attach this policy to their IAM user (they also need steps 1–2
on their computer):

```bash
POLICY=$(cd iac && terraform output -raw admin_tunnel_policy_arn)
aws iam attach-user-policy --user-name THEIR-IAM-USER --policy-arn $POLICY
```

### 13.2 Put the panel and Grafana on their own subdomains (manual certificate)

This is **a second load balancer**, created by the same stack, that publishes exactly two containers.
The API load balancer stays internal and `admin-service` stays off every listener, so nothing else
becomes public.

The **certificate is made by hand in ACM** and pasted in as an ARN: Terraform never requests, validates
or renews it, because validation needs DNS records at GoDaddy. No WAF is involved (13.3).

**Do it in this order.** Every step says which value it needs and where that value comes from, so
nothing can turn out to be "not found". The headings below are numbered the same way:

| # | Do this | Value needed | Comes from |
|---|---|---|---|
| 1 | Request the certificate | the host names | your domain |
| 2 | Add its validation CNAME at GoDaddy, then wait for **Issued** | `_<hash>` / `_<hash>.acm-validations.aws` | ACM → the certificate → **Domains** |
| 3 | Paste the ARN into `terraform.tfvars` | `arn:aws:acm:ap-south-1:…:certificate/…` | ACM → the certificate → **ARN** |
| 4 | `terraform apply` | load balancer DNS name | `terraform output -json admin_ingress` |
| 5 | Add two CNAMEs at GoDaddy | `admin`, `grafana` | `alb_dns_name` from step 4's output |
| 6 | Verify | HTTP 200 / 301, certificate subject | `curl` and `openssl` below |
| 7 | Lock it down (optional) | your own IP | `curl -s https://ifconfig.me` |

#### Step 1 – Request the certificate (ACM, region `ap-south-1`)

Console → **Certificate Manager**. Check the region selector reads **Asia Pacific (Mumbai)
`ap-south-1`** *before* requesting anything. This is the trap worth reading twice: an ALB can only use
a certificate from **its own** region, and a certificate in `us-east-1` is for CloudFront — it never
attaches and the apply fails with `CertificateNotFound`.

1. **Request a certificate** → **Request a public certificate**.
2. **Fully qualified domain names:** `*.docvaultsecure.in`
   - The wildcard covers `admin.docvaultsecure.in`, `grafana.docvaultsecure.in` and any subdomain you
     add later, with **one** validation record to maintain.
   - Do **not** add the apex `docvaultsecure.in`: nothing in this stack serves the apex (the website is
     `www`, on Amplify), and a wildcard never covers the apex anyway.
   - Prefer explicit names? `admin.docvaultsecure.in` + `grafana.docvaultsecure.in` works identically
     and creates two validation records instead of one.
   - Adding the apex `docvaultsecure.in` as an extra name is harmless (one more validation record) but
     nothing in this stack uses it: Amplify serves the site on `www` with its own certificate.
3. **Validation method: DNS.** Key algorithm **RSA 2048**.
4. **Request**.

There is deliberately **no `api.docvaultsecure.in`**: the website reaches the API through its own
`/api/*` Amplify rewrite, so API Gateway needs no host name and this certificate is not used by it.
Nothing extra has to be created for the API, and no WAF is attached to either load balancer.

#### Step 2 – Add the validation record at GoDaddy

Open the certificate → **Domains** → find the **CNAME name** and **CNAME value** (one row for a
wildcard, two for explicit names):

| Type | Name (GoDaddy field) | Value |
|---|---|---|
| `CNAME` | `_<hash>` | `_<hash>.acm-validations.aws` |

What breaks it (each of these is a real "Pending validation forever"):

- putting the full name in GoDaddy's name field — it appends `.docvaultsecure.in` itself, so type only
  `_<hash>`;
- `https://` or a trailing dot in the value;
- an existing record with the same name (a CNAME cannot share its name);
- a wildcard record in the zone answering for `_<hash>` before the real record does.

Check it, then watch the status:

```bash
dig +short CNAME _<hash>.docvaultsecure.in          # _<hash>.acm-validations.aws.
aws acm describe-certificate --region ap-south-1 \
  --certificate-arn arn:aws:acm:ap-south-1:<account-id>:certificate/<uuid> \
  --query 'Certificate.[Status,DomainName]' --output text      # ISSUED ...
```

Issuance is usually 5–30 minutes, occasionally a few hours. **Nothing else waits for it**: the tunnel
(13.1) is unaffected and the website never uses this certificate. Leave the record in place afterwards —
ACM renews the certificate automatically only while it is published.

#### Step 3 – Paste the ARN

```hcl
# iac/terraform.tfvars
admin_ingress_domain          = "docvaultsecure.in"
admin_ingress_certificate_arn = "arn:aws:acm:ap-south-1:123456789012:certificate/xxxxxxxx-..."
```

Copy the ARN from ACM → the certificate → **ARN**. **Both values are needed:** with an empty ARN
nothing at all is created for this feature (no load balancer, no target groups, no cost), so there is
no half-built state and nothing to clean up. A certificate from another region is rejected at plan time
with a message that says exactly that.

#### Step 4 – Apply: load balancer, listeners, target groups

```bash
cd iac
terraform apply -var-file=terraform.tfvars
# image_tag comes from terraform.tfvars (written in step 9), so this works in a fresh terminal
terraform output -json admin_ingress
cd ..
```

That output is the **only** source of the CNAME value used in step 5:

```json
{
  "alb_dns_name": "docvault-prod-admin-alb-1234567890.ap-south-1.elb.amazonaws.com",
  "alb_zone_id": "ZP97RAFLXTNZK",
  "hostnames": ["admin.docvaultsecure.in", "grafana.docvaultsecure.in"],
  "certificate_arn": "arn:aws:acm:ap-south-1:…:certificate/…"
}
```

What the apply creates, and where it lands (nothing to look up yourself — you never need a VPC, subnet
or security-group id by hand; Terraform passes them):

- the internet-facing ALB in the stack's existing **public** subnets
  (`docvault-prod-public-ap-south-1a` / `-1b`, created in step 9 — the same ones the NAT gateway uses);
- its security group: `80`/`443` in from `admin_ingress_allowed_cidrs`, out only to the tools' ports;
- one target group per tool (`docvault-prod-admin-web` → port 80, `docvault-prod-grafana` → port 3000),
  health-checked on `/healthz` and `/grafana/api/health`;
- the HTTPS listener on 443 with **your** certificate, the `:80` → `:443` redirect, and one host rule
  per tool;
- `admin-web` and `grafana` register in the new target groups (only those two services restart).

If the apply stops with `CertificateNotFound`, the ARN is from another region or was deleted — fix the
ARN; the certificate itself is fine.

After that apply, run **Deploy backend** once (or `scripts/deploy-service.sh grafana $TAG` and
`... admin-web $TAG`). The load balancer and its target groups are new, so ECS starts a deployment for
the two tools anyway, but their *task definitions* are CI-owned (`ignore_changes = [task_definition]`):
the newest revision – the one that now carries `GF_SERVER_ROOT_URL=https://grafana.<domain>/grafana/`
– only reaches the container through that roll.

#### Step 5 – Point the two names at it

GoDaddy → **DNS** → **Add New Record → CNAME**, name = the label only:

| Type | Name | Value |
|---|---|---|
| `CNAME` | `admin` | `alb_dns_name` from step 4 |
| `CNAME` | `grafana` | the same value |

Both point at the same load balancer — it chooses the container from the `Host` header, which is why a
CNAME is enough here. No forwarding, no path, no `https://`. If GoDaddy has a parked `A` record on
either name, delete it first (a CNAME cannot share its name).

#### Step 6 – Verify

```bash
dig +short CNAME admin.docvaultsecure.in                        # ...elb.amazonaws.com.
curl -sI https://admin.docvaultsecure.in/healthz | head -1                            # HTTP/2 200
curl -s -o /dev/null -w '%{http_code}\n' https://admin.docvaultsecure.in/admin/login  # 200
curl -sI http://admin.docvaultsecure.in | grep -i '^location'                         # https://…
curl -s  https://grafana.docvaultsecure.in/grafana/api/health                         # {"database":"ok",…}
openssl s_client -connect admin.docvaultsecure.in:443 \
  -servername admin.docvaultsecure.in </dev/null 2>/dev/null \
  | openssl x509 -noout -subject -issuer
```

The last command must print your name (`*.docvaultsecure.in`) and `issuer=…Amazon` — that proves the
listener is using the hand-made certificate. A browser warning instead means the certificate does not
cover the host you opened (a wildcard covers one level only: `a.admin.…` is not covered).

Grafana keeps its `/grafana/` path even on its own host (the image is built with
`serve_from_sub_path = true`), so the address is `https://grafana.<domain>/grafana/` and the tunnel's
path still matches.

Log in with the same credentials as in 13.1 (your `admin_email` / `ADMIN_PASSWORD` for the panel,
`admin` / `GRAFANA_ADMIN_PASSWORD` for Grafana). The tunnel keeps working next to it — it is a second
way in, not a replacement.

#### Step 7 – Lock it down

The default allows the whole internet to the two login pages. They are password protected and every
`/api/admin/*` call goes through the per-IP rate limiter in `admin-service`, but there is no WAF in
front of them. Read your address with `curl -s https://ifconfig.me`, then:

```hcl
admin_ingress_allowed_cidrs = ["203.0.113.10/32"]
```

and apply. Keep the tunnel (13.1) for the days you are on another network.

#### Turning it off, or replacing the certificate later

- **Remove the public door:** set `admin_ingress_certificate_arn = ""` and apply. The load balancer,
  its listeners and the target groups are deleted; the tools return to tunnel-only. Then delete the two
  CNAMEs at GoDaddy yourself — they are not in the Terraform state.
- **The certificate is yours, not Terraform's.** Delete it in ACM only after the ARN has been removed
  from `terraform.tfvars` and applied (ACM refuses to delete a certificate a listener still uses).
- **Replacing it** (new domain, or you deleted and re-requested): request the new certificate, add its
  validation record, wait for **Issued**, paste the new ARN, apply. The old validation record can then
  be deleted — a stale `_<hash>` from a deleted certificate validates nothing.

### 13.3 Why there is no WAF here

WAF is a paid, per-request service and it is **not** part of this stack. What actually protects the
admin console is already in place: HTTPS with your own certificate, a security group limited to
`admin_ingress_allowed_cidrs`, a private origin (the containers have no public address and are only
reachable from this load balancer), per-IP rate limiting and a password on both tools. If you ever want
WAF, attach a **REGIONAL** web ACL to this load balancer in the console; a CloudFront-scope WAF cannot
be used without a CloudFront distribution of your own.


---

## 14. Connect GitHub Actions (automatic deployments)

One command creates a CI user with an access key and stores it in your repo secrets (never shown):

```bash
scripts/create-ci-user.sh YOUR-USERNAME/docvault-old
# stored AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY / AWS_REGION in YOUR-USERNAME/docvault-old
```

The script also stores the `AWS_REGION` variable (every workflow uses it). Add the other two:

```bash
gh variable set TF_STATE_BUCKET   --repo YOUR-USERNAME/docvault-old --body docvault-terraform-state-123456789012
gh variable set CURRENT_IMAGE_TAG --repo YOUR-USERNAME/docvault-old --body $TAG
```

`CURRENT_IMAGE_TAG` overrides `image_tag` from `terraform.tfvars` **only when it is set**; if you leave
it unset, the file is the single source of truth for the tag. (It is there so the very first
Infrastructure run cannot plan an empty image tag.)

**Give the Infrastructure workflow your settings.** `iac/terraform.tfvars` is git-ignored (it holds
the SES SMTP password), so the runner has no copy of it. Store it once as a repository secret:

```bash
gh secret set TFVARS --repo YOUR-USERNAME/docvault-old < iac/terraform.tfvars
```

Re-run that line **every time `iac/terraform.tfvars` changes** (`image_tag`, `app_public_url`,
`admin_ingress_*`, sizing). The plan job uses exactly this file, so a stale copy plans – and applies –
the old settings: for example an old copy without `admin_ingress_domain` deletes the public admin load
balancer on the next approved apply. Without the secret the workflow stops immediately with
`Repository secret TFVARS is empty`, which is the intended behaviour.

Check: GitHub → **Settings → Secrets and variables → Actions** lists the two secrets and three
variables.

*(Optional)* Approval gates: **Settings → Environments** → create `production` and `infra` → tick
**Required reviewers** → add yourself. Without this, deployments run without asking.

> ⚠️ This key has **AdministratorAccess**. Protect the `main` branch (Settings → Branches → require
> pull requests) and rotate the key every 90 days by running the same script again.

---

## 15. Day-to-day: how you deploy

| You change… | Do this | What happens |
|---|---|---|
| `backend/**` (APIs, admin API, Prometheus sidecar, Grafana dashboards), `admin/**` (admin console) or `scripts/**` | `git push` to `main` → workflow **Deploy backend** | tests (when backend code changes) → build and scan only the affected images → roll only the affected services in parallel → smoke test. A failure puts updated services back automatically. |
| `frontend/**` (user website) | `git push` → workflow **Deploy website** | build → Amplify → check the site **and** `/api/*` → auto-restore on failure |
| `iac/**` (infrastructure) | `git push`, then **Actions → Infrastructure → Run workflow** | shows a plan, applies after your approval |

The admin console code lives in `admin/` and is built into the `admin-web` image. After changing
it, run **Actions → Deploy backend** (it rebuilds all images). Grafana dashboards live in
`backend/grafana/dashboards/` (app metrics) and `backend/grafana/dashboards-aws/` (CloudWatch, AWS
only), the datasources in `backend/grafana/provisioning/datasources/`, and the Prometheus scrape/remote-write config in
`backend/prometheus/`; both roll out with **Deploy backend**, because each API task carries its own
sidecar.

After a Terraform change that edits server settings, run **Deploy backend** once so the servers pick
it up. Pull requests run **CI** (ruff, bandit, pip-audit, the backend tests, both frontend builds,
`terraform validate`, shellcheck and a Trivy scan of every image).

**One service, or one version, without a full pipeline.** These do exactly what the workflows do
(the workflows call the same scripts), and they take a minute instead of a full build:

```bash
scripts/deploy-service.sh user-service $TAG                 # roll one service forward
scripts/rollback-service.sh user-service previous           # its last known good version
scripts/rollback-service.sh document-service a1b2c3d4e5f6   # one exact version
scripts/rollback-service.sh all previous                    # every service
scripts/rollback-frontend.sh previous                       # the website
```

Through CI instead: **Actions → Deploy backend → Run workflow** with
`services = user-service document-service` (default: all), or **Actions → Rollback backend → Run
workflow** with `component = user-service` and `target = previous` / an exact 12-character tag.

The workflow only builds and rolls services affected by the changed files, and it rolls every
selected service at the same time. Work that is already done is skipped: an image whose commit tag
is already in ECR is not rebuilt, rescanned or pushed, and a service already running that tag on
the newest task definition is left alone (it is also left out of the automatic rollback).

Deployments are asynchronous by default: the workflow registers a new task definition revision for
each changed image, starts the ECS rolling update, runs the smoke test and returns without waiting
for the rollout to finish. ECS keeps minimum healthy 100% / maximum 200% and the deployment circuit
breaker with automatic rollback. An EventBridge rule forwards deployment completion and failure
events to the alarm SNS topic, so failures are still reported after the workflow has finished.
Set `wait = true` on **Deploy backend** if you want the job to wait for the rollouts to finish.

---

## 16. Roll back a bad release

Automatic: ECS cancels a release whose containers are unhealthy; the pipeline restores services if
the smoke test fails.

Manual, and split by side so a bad backend release and a bad website build are undone
independently:

- **Actions → Rollback backend → Run workflow** → `component` = `all` (every service, in deploy
  order) or one service; `target` = `previous` (the last good version) or a specific 12-character
  tag. Runs in the `deploy-backend` concurrency group, so it cannot overlap a rollout, and ends with
  the full smoke test.
- **Actions → Rollback website → Run workflow** → `version` = `previous` or a specific 12-character
  build; it re-uploads that zip to Amplify, then checks the site and the `/api` rewrite. Runs in the
  `deploy-frontend` group, independent of ECS.

From your terminal:

```bash
scripts/rollback-service.sh all previous
scripts/rollback-frontend.sh previous
```

The **database is not rolled back by code.** Keep database changes backwards-compatible (add first,
remove one release later). To recover data: restore Aurora to a point in time (kept 14 days) or an
older file version from S3 (versioning is on).

---

## 17. Before real users arrive (checklist)

- [ ] SES out of the sandbox (step 5).
- [ ] Custom domain answers over HTTPS and `app_public_url` is applied (step 12).
- [ ] HTTPS end to end checked (**12.8**): padlock on `www`, `http://` redirects to `https://`, the API
      answers on the same origin, `strict-transport-security` is present, `openssl` shows the right
      certificate and refuses TLS 1.0/1.1, and the session cookie is `Secure` + `HttpOnly` + `Lax`.
- [ ] Admin and Grafana passwords changed (step 13.1).
- [ ] If you used step 13.2: `admin.` and `grafana.` answer over HTTPS, the padlock shows **your**
      certificate, `admin_ingress_allowed_cidrs` is narrowed to your network, and the certificate's
      validation `_<hash>` record is still published (ACM renews only while it is). Keep
      `admin_ingress_certificate_arn` and `admin_ingress_domain` in the **TFVARS** repository secret in
      sync, or the next CI apply removes the load balancer.
- [ ] **Back up the document encryption key offline** (password manager). If it is lost, every stored
      document is **permanently unreadable**:
  ```bash
  aws secretsmanager get-secret-value --secret-id docvault/prod/app --query SecretString --output text | jq -r .DOCUMENT_ENCRYPTION_KEY
  ```
- [ ] Alarm emails: click **Confirm** in the "Subscription Confirmation" email AWS sent to `alarm_email`.
- [ ] Sign in once and check the recorded IP is **yours**, not an AWS address. If it is AWS's, change
      `trusted_proxy_hops` in `terraform.tfvars` from `3` to `2` or `4`, apply, and run **Deploy backend**.
      (`3` = Amplify edge, API Gateway and the load balancer each append one `X-Forwarded-For` entry;
      the app reads the client address from the right, so a spoofed header is ignored. The admin
      console sits behind one proxy, so `admin-service` uses `1`.)
- [ ] Uploads are limited to **9 MB** (API Gateway allows 10 MB at most; `max_upload_mb` in
      `terraform.tfvars` drives the app's own limit).
- [ ] API Gateway throttling (`api_throttle_rate` / `api_throttle_burst`) and the app's own per-IP
      limits are the abuse protection. There is no WAF; if you want one later, attach a **REGIONAL**
      web ACL to the internal load balancer (a CloudFront-scope WAF cannot be used without a
      CloudFront distribution).

---

## Appendix A – You already applied an older revision

Every resource now lives inside a **module** under `iac/modules/`. A state file written by the older
flat layout stores those resources at the top level, so a plan would replace them – for Aurora that
means destroying the cluster and its data. Move the addresses **in place** first; nothing is created
or destroyed:

```bash
cd iac
terraform init -backend-config="bucket=docvault-terraform-state-123456789012"
terraform state list > /tmp/docvault-state.txt
cd ..
scripts/state-to-modules.sh                 # prints the `terraform state mv` commands
scripts/state-to-modules.sh --apply         # runs them
```

Only top-level addresses are touched: resources already under `module.*` and data sources are left
alone, and an address declared in more than one module is reported instead of guessed. Check the
result before planning:

```bash
cd iac && terraform plan -var-file=terraform.tfvars | tail -5
```

The plan may still **delete** things the old revision created and the modular stack no longer wants –
CloudFront distribution, WAF web ACL, VPC endpoints, the `db-migrate` repository and its task
definition, and the `docvault/prod/database` secret – and **add** the internet gateway, public
subnets, the NAT gateway and its elastic IP. That is expected; it is the same change the other copy
of this project made. What the plan must **not** do is replace Aurora, the S3 buckets or the Amplify
app: if it does, stop and read the plan output before confirming.

The **SES resources are gone from the configuration** – email is hand-made now. Any
`module.ses.*` address still in your state (normally `aws_ses_email_identity` for the admin
address, plus DKIM/MAIL FROM/DMARC records and the SMTP IAM user) is **destroyed** by this apply.
That is intended: do step 5 first if you want the sending domain to stay live without a gap, or
inspect with `terraform state list | grep ses` and `terraform state rm` those addresses if you would
rather keep them by hand. The twin of this change on the Terraform side is that the SMTP
credentials are now inputs, so `terraform plan` asks for `smtp_username` / `smtp_password` unless
they are already in `terraform.tfvars`.

Then continue at **step 10**. Your tables and data stay exactly as they are: the startup bootstrap
creates only what is missing and never touches a table that already holds rows. The old
`docvault_app` MySQL user stays in the database; drop it once nothing uses it:

```sql
DROP USER IF EXISTS 'docvault_app'@'%';
```

---

## Appendix B – Troubleshooting (errors people actually hit)

| What you see | What it means / what to do |
|---|---|
| `Your account must be verified before you can add new CloudFront resources` | You are running an older copy of the project. This version creates no CloudFront distribution. Copy the new `iac/` files and redo Appendix A. |
| `Value for undeclared variable … enable_cloudfront` (or `enable_waf`, `waf_rate_limit`) | Old lines in `terraform.tfvars`. Delete them. |
| `jq : The term 'jq' is not recognized` (PowerShell) | Wrong terminal. Open **Git Bash** (or WSL) and install jq as in step 1. |
| `Warning: Applied changes may be incomplete … -target` | Normal after step 7. Not an error. |
| `Invalid target … module.ecr` | You are running an older flat `iac/`. The registries live in `module.ecr` now. |
| `Amplify: CreateApp … Rate exceeded` | AWS is throttling Amplify on a new account. Test with `aws amplify create-app --name test-delete-me --region ap-south-1`. If it works, delete the test app and re-run apply with `-parallelism=1`. If it fails too: **console → Amplify → Create new app → Deploy without Git provider** named exactly `docvault-prod-web`, then import it: `terraform import -var-file=terraform.tfvars module.amplify.aws_amplify_app.web <app id>` (and `module.amplify.aws_amplify_branch.main <app id>/main`); or open an AWS Support case ("Account and billing") asking to lift the Amplify `CreateApp` throttle. |
| `AddressLimitExceeded` / `Elastic IP … limit` when the NAT gateway is created | New accounts allow 5 elastic IPs. Release unused ones: `aws ec2 describe-addresses --query 'Addresses[].[AllocationId,AssociationId]' --output text`, then `aws ec2 release-address --allocation-id <id>` for unassociated ones, and re-apply. |
| `EntityAlreadyExists: Role with name docvault-prod-… already exists` | A previous interrupted apply created it but Terraform did not record it. Import it: `terraform import -var-file=terraform.tfvars module.iam.aws_iam_role.execution docvault-prod-ecs-execution` (find the exact address in `iac/modules/iam/main.tf`). Never run two Terraform commands at once; never press Ctrl+C during apply. |
| `Resource already managed by Terraform` while running `state-to-modules.sh --apply` | That address was already moved. Re-run without `--apply` and skip the lines that fail. |
| A service keeps restarting, logs mention `CannotPullContainerError` or `no space`/timeout | The tasks are not reaching the internet. Check **VPC → NAT gateways** is *Available* and **Route tables → docvault-prod-private** has `0.0.0.0/0 → nat-…`. Re-apply if it is missing. |
| A service restarts, logs mention `SecretAccess`, `logs:` or `S3 … AccessDenied` | The task cannot reach AWS APIs. Same NAT check as above. |
| `tag invalid: The image tag … already exists` | Registry tags cannot be overwritten. `bootstrap-images.sh` skips existing images; use a new commit for new code. |
| Script error mentioning `C:/Program Files/Git/docvault/...` | Git Bash rewrites `/paths`. The scripts already turn this off; if you typed an `aws ssm` command yourself put `MSYS_NO_PATHCONV=1` in front. |
| `jq: command not found` / `zip` missing | Install jq (step 1). The website script falls back to Python when `zip` is missing. |
| `Docker is not running` | Start Docker Desktop and wait until it says "running". |
| `admin-tunnel.sh`: "Session Manager plugin is not installed" | Step 1, last row. Close and reopen the terminal afterwards. |
| `admin-tunnel.sh`: "bastion … is not Online" | Wait 2–3 minutes after `terraform apply`. Still failing? **EC2 → the `docvault-prod-bastion` instance** must be *running* and able to reach Session Manager through the NAT gateway. |
| `terraform apply` fails creating the EC2 instance (`InvalidParameterValue`, `not eligible`, `VcpuLimitExceeded`, or a free-plan message) | New/free AWS accounts may forbid launching EC2 at all. The bastion is `t3.micro` with the x86_64 AMI (free-tier eligible). If your account still refuses, set `enable_bastion = false` in `terraform.tfvars` and apply: the website, APIs and database still deploy, only the private admin tunnel is unavailable until you enable it again. |
| `admin-service` restarts; logs say `Table 'docvault.admin_roles' doesn't exist`, `Access denied for user 'docvault_app'`, or the admin console has no login | You are running a mix of old and new pieces. Apply Terraform (the services switch to the master user), then run **Deploy backend** so the new images – which create the schema at startup – are running. |
| Logs say `schema file /srv/schema.sql not found` | The image predates the schema bootstrap. Rebuild it (**Deploy backend**) – every API image must contain `/srv/schema.sql`. |
| Logs say `database schema applied (0 statements)` | The image's `mysql.sql` is empty or missing its tables. Rebuild it with the current `backend/mysql.sql`. |
| `docvault/prod/database` secret not found after an upgrade | Expected: Terraform removes it because the services now read the RDS-managed master secret. Old tasks still using it are replaced by the rolling deploy. |
| `AccessDeniedException … ssm:StartSession` | Your IAM user lacks the tunnel policy (step 13, last box). |
| Tunnel opens but the page shows `502 Bad Gateway` | `admin-service` or `admin-web` is not healthy yet. `aws logs tail /docvault/prod/admin-service --since 10m` and re-run step 10. |
| Grafana shows "No data" | Check the `prometheus` container in the task: `aws logs tail /docvault/prod/user-service --log-stream-name-prefix prometheus --since 10m`. It needs `AMP_REMOTE_WRITE_URL` (from the workspace) and its task role; a missing datasource URL in Grafana means `AMP_QUERY_URL` was not injected. Re-apply and run **Deploy backend**. |
| The site loads but every `/api/...` returns 403 with `{"detail":"Forbidden"}` | The request reached the load balancer but matched no path rule (or the path is `/api/admin/*`, which is private by design). Check the URL starts with `/api/` and that the service is healthy. |
| `/api/...` returns 404 with `Not Found` (API Gateway style) | The Amplify rewrite is missing. Check **Amplify → App settings → Rewrites and redirects** lists `/api/<*>` → `https://<api id>.execute-api.ap-south-1.amazonaws.com/api/<*>`. Re-apply Terraform if it is gone. |
| No sign-in email | SES still in the sandbox or the address is not verified (step 5). Log lines show `email delivery failed`. |
| Task logs say `email delivery failed` with `SMTPAuthenticationError` or `535 Authentication Credentials Invalid` | The `smtp_username` / `smtp_password` in `terraform.tfvars` are wrong or were created in another region. Redo step 5.5, then `terraform apply` and **Deploy backend** so the tasks restart with the new secret value. |
| Amplify custom domain stays *Pending verification* | The two CNAMEs are missing or wrapped: at GoDaddy the name must be only the label (`_<hash>`, `www`) — the domain is appended for you — and the value must have no `https://` and no trailing dot. Check with `dig +short CNAME www.docvaultsecure.in`. Also delete GoDaddy's parked `www` record first (step 12.3). |
| `https://admin.<domain>` times out and `http://` does not redirect | Either the CNAMEs are missing, or `admin_ingress_certificate_arn` is still `""` so no load balancer was created at all (step 13.2). Check `terraform output admin_ingress` is not null. |
| `terraform apply` fails with `CertificateNotFound` | The ARN is from another region (a `us-east-1` certificate is for CloudFront) or the certificate was deleted. Request/keep it in `ap-south-1` and paste that ARN. |
| `terraform plan` fails with `admin_ingress_certificate_arn must be an ACM certificate in ap-south-1` | Same cause as above — the region guard is telling you before the apply can fail halfway. |
| The browser shows a certificate warning although ACM says **Issued** | The certificate does not cover the name you opened: `*.docvaultsecure.in` covers exactly one level (`admin.docvaultsecure.in`), not `a.admin.…`. Request it with the right names, or open the right host. |
| `admin.` / `grafana.` shows a plain `Not found` | The request reached the load balancer but the `Host` header matched no rule: the GoDaddy record was made as *Forwarding* instead of a plain CNAME, or it points somewhere else. Fix the record (step 13.2). |
| `admin.` / `grafana.` answers `503` | The target is not healthy yet: `aws ecs describe-services --cluster docvault-prod-cluster --services admin-web grafana --query 'services[].{s:serviceName,r:runningCount}'`. Wait 2 minutes, or run **Deploy backend**. |
| The subdomains worked yesterday and now time out | You are on a different network and `admin_ingress_allowed_cidrs` no longer includes your address. Use the tunnel, or add the range and apply. |
| The ACM certificate stays *Pending validation* | Records 1–2 of step 13.2 are missing or wrapped: name must be the label only (`_a1b2c3.admin`), value has no `https://` and no trailing dot. `dig +short CNAME _a1b2c3.admin.<domain>` must answer. |
| `https://docvaultsecure.in` (no `www`) does not load | DNS cannot hold a CNAME at the apex. Use GoDaddy **Forwarding** to `https://www.docvaultsecure.in` (301) as in step 12.3; do not point the apex at Amplify. |
| The site loads but the browser shows **Not secure**, or the console logs a **mixed content** block | Something was hard-coded as `http://`. The app only calls relative `/api/...` paths, so check your own edits, then re-run the checks in **12.8**. The site itself must always be opened on `https://www.…`. |
| A **new** subdomain answers on `http` but the browser refuses it | Expected: the APIs send HSTS with `includeSubDomains`, so the whole domain is https-only for a year in that browser. Serve it over https (or use a different domain). |
| `curl https://admin.…` warns about the certificate although ACM says **Issued** | See the row above about the certificate and name: `*.docvaultsecure.in` covers one level, and the listener must use the ARN from `ap-south-1`. |
| Upload fails with 413 | The file is bigger than 9 MB. |
| `terraform plan` shows an Error | The message names the file and line. Copy it exactly when asking for help. |

---

## Appendix C – Cheaper test setup, and removing everything

`iac/terraform.tfvars` already ships with testing values:

```hcl
db_instance_class          = "db.r6g.large"
db_instance_count          = 1
redis_node_type           = "cache.t3.micro"
enable_dr                 = false
enable_deletion_protection = false
```

(`db.t4g.medium` looks cheaper but is orderable in `ap-south-1a` only for Aurora MySQL 3.08.2, and
that AZ often has no capacity – RDS then sits in `insufficient-capacity` for ~20–40 minutes before
the apply fails. `db.r6g.large` is orderable in `ap-south-1a/b/c`. `db.t3.medium` is the cheaper
fallback if you want to try the smaller tier again. `cache.t3.micro` is used for Redis because
`cache.t4g.micro` is regularly out of capacity in `ap-south-1a/1b`: the replication group then fails
with `unexpected state 'create-failed'` and, in the ElastiCache event history, `… does not have
sufficient capacity`. Both types have 0.5 GiB and support Multi-AZ.)

Lower capacity and availability, and nothing that blocks a teardown. The load balancer and the NAT
gateway still cost money while the stack exists, and the Managed Prometheus workspace keeps its
per-series cost. For production, raise the instance sizes and set
`enable_deletion_protection = true`.

### Removing everything (the order matters)

Three pieces were made by hand and Terraform never knew about them: the **Amplify domain association**
(step 12), the **SES identity + SMTP IAM user** (step 5) and the **ACM certificate** for `admin.` /
`grafana.` (step 13.2). Terraform owns the load balancer that uses that certificate, but not the
certificate and not the **records**. Remove all of it **first**, then destroy the stack. Otherwise you
are left with a domain pointing at an app that no longer exists, an SES identity that keeps counting
against the account, an IAM user whose access key nobody watches, a certificate nobody renews, and DNS
entries aimed at a load balancer that has been deleted.

**1. Disconnect the domains.** Amplify → app `docvault-prod-web` → **Hosting → Custom domains** →
`docvaultsecure.in` → **Disassociate**. Then delete the records you added at GoDaddy (the `_<hash>`
and `www` CNAMEs) and the apex forwarding rule.

If you enabled step 13.2, delete its **three** records as well (the `_<hash>` validation CNAME and the
`admin` / `grafana` CNAMEs), then delete the certificate in **Certificate Manager → Actions → Delete**.
`terraform destroy` removes the load balancer and its target groups, but neither the certificate nor
the records are in the state. Order matters here too: clear `admin_ingress_certificate_arn` and apply
(or run the destroy) **before** deleting the certificate — ACM refuses to delete a certificate a
listener still uses.

If you rebuild the stack later, the certificate you already have still works: paste the same ARN and
skip steps 1–3 of 13.2. Only re-request one if you deleted it — a new certificate means new validation
records.

**2. Delete SES** (region `ap-south-1`):

```bash
# identity: also drops the DKIM tokens and the MAIL FROM setting
aws ses delete-identity --identity docvaultsecure.in

# the SMTP user created by "Create SMTP credentials"
aws iam list-users --query 'Users[?contains(UserName,`ses-smtp`)].UserName' --output text
for k in $(aws iam list-access-keys --user-name docvault-prod-ses-smtp \
             --query 'AccessKeyMetadata[].AccessKeyId' --output text); do
  aws iam delete-access-key --user-name docvault-prod-ses-smtp --access-key-id "$k"
done
for p in $(aws iam list-user-policies --user-name docvault-prod-ses-smtp \
             --query 'PolicyNames[]' --output text); do
  aws iam delete-user-policy --user-name docvault-prod-ses-smtp --policy-name "$p"
done
aws iam delete-user --user-name docvault-prod-ses-smtp
```

Then remove the leftover records in GoDaddy (`_amazonses`, the three `*._domainkey`
CNAMEs, `bounce` MX + TXT, `_dmarc`).

SES is a regional email service, **not** a VPC resource: it owns no security group and no subnet, so
nothing in the VPC has to be cleaned up for it. Deleting the identity and the SMTP user is the whole
teardown.

**3. Destroy the stack.** Everything Terraform created goes, including the secret
`docvault/prod/smtp` that held the two SMTP values:

```bash
cd iac
terraform destroy -var-file=terraform.tfvars
```

A full teardown of this stack (187 resources) completes in one run, and the usual destroy blockers
are already handled in the modules:

| Would normally block a destroy | How this stack avoids it |
| --- | --- |
| ECR repositories still holding images (IMMUTABLE tags cannot be overwritten) | `force_delete = !var.enable_deletion_protection` → `true`, so Terraform empties each of the 7 repositories and deletes it |
| Versioned S3 buckets with objects and delete markers | `force_destroy = true` on the documents and frontend-artifacts buckets |
| Secrets Manager recovery window (`… already scheduled for deletion`) | `recovery_window_in_days = 0`, so the secrets are deleted immediately |
| ALB / Aurora / Redis deletion protection, final DB snapshot | `enable_deletion_protection = false` → no protection and `skip_final_snapshot = true` |
| Amplify app + branch, HTTP API + VPC link, NAT gateway + elastic IP, bastion, Prometheus workspace | deleted by Terraform in dependency order |

If you previously applied with protection on, turn it off with one apply first, then destroy:

```bash
terraform apply -var-file=terraform.tfvars -var enable_deletion_protection=false
terraform destroy -var-file=terraform.tfvars -var enable_deletion_protection=false
```

For a real production account, apply with `-var enable_deletion_protection=true` instead: the ALB and
database then refuse to be deleted by accident, a final Aurora snapshot is kept, and deleted secrets
stay recoverable for 7 days (destroying then needs protection turned off first, which is the point).

### What `terraform destroy` does not delete

These are created outside Terraform (or by AWS on the stack's behalf) and have to be removed by hand.
The hand-made SES identity, SMTP user and Amplify domain association are already covered in the
numbered block above. On Windows, run `export MSYS_NO_PATHCONV=1` first, otherwise Git Bash rewrites
the `/aws/...` paths.

1. **CloudWatch log groups AWS created for the stack** (Amplify access logs, ECS Container Insights,
   Aurora logs). They cost nothing measurable but keep the account tidy:

   ```bash
   aws logs describe-log-groups --query 'logGroups[].logGroupName' --output text | tr '\t' '\n' | grep docvault
   aws logs delete-log-group --log-group-name /aws/rds/cluster/docvault-prod-aurora/error   # repeat per name
   ```

2. **IAM roles from earlier deployments.** Roles such as `docvault-prod-user-api-task`,
   `docvault-prod-maintenance` or `AmplifyGen3Execution-docvault-prod-*` are not in the current state,
   so the destroy ignores them. Detach their policies, then delete them:

   ```bash
   for r in $(aws iam list-roles --query 'Roles[?contains(RoleName,`docvault`)].RoleName' --output text); do
     for p in $(aws iam list-attached-role-policies --role-name "$r" --query 'AttachedPolicies[].PolicyArn' --output text); do
       aws iam detach-role-policy --role-name "$r" --policy-arn "$p"
     done
     for p in $(aws iam list-role-policies --role-name "$r" --query 'PolicyNames[]' --output text); do
       aws iam delete-role-policy --role-name "$r" --policy-name "$p"
     done
     aws iam delete-role --role-name "$r"
   done
   ```

   If one is reported as attached to an instance profile, remove it from the profile first
   (`aws iam remove-role-from-instance-profile --instance-profile-name <profile> --role-name "$r"`).

3. **KMS keys.** They cannot be deleted on the spot: the destroy only schedules them. The aliases
   disappear immediately, the keys stay listed by `aws kms list-keys` in `PendingDeletion` for 30 days
   and then vanish on their own. To shorten that to the 7-day minimum:

   ```bash
   aws kms schedule-key-deletion --key-id <key id> --pending-window-in-days 7
   ```

4. **ECS task definition revisions** stay registered as INACTIVE after the services are deleted. They
   cost nothing and cannot be removed, only deregistered.

5. **The Terraform state bucket.** It has no `force_destroy` (deleting it by accident would throw away
   the state of a live stack), so it must be emptied — every version and delete marker — before the
   backend stack can be destroyed:

   ```bash
   BUCKET=docvault-terraform-state-$(aws sts get-caller-identity --query Account --output text)
   aws s3 rm "s3://$BUCKET" --recursive
   aws s3api delete-objects --bucket "$BUCKET" --delete \
     "$(aws s3api list-object-versions --bucket "$BUCKET" --query '{Objects: Versions[].{Key:Key,VersionId:VersionId}}' --output json)"
   aws s3api delete-objects --bucket "$BUCKET" --delete \
     "$(aws s3api list-object-versions --bucket "$BUCKET" --query '{Objects: DeleteMarkers[].{Key:Key,VersionId:VersionId}}' --output json)"
   cd iac/backend
   terraform destroy
   ```

   Repeat the two `delete-objects` calls until the listing prints no `Versions`/`DeleteMarkers`, then
   destroy. Only do this once the application stack is gone: the bucket holds its state.

6. **The CI user**, if you created one:

   ```bash
   aws iam delete-access-key --user-name docvault-prod-github --access-key-id <id from create-ci-user output>
   aws iam detach-user-policy --user-name docvault-prod-github --policy-arn <attached policy arn>
   aws iam delete-user --user-name docvault-prod-github
   ```

To confirm the account is empty (all of these should print nothing):

```bash
aws ecr describe-repositories --query 'repositories[].repositoryName' --output text
aws s3api list-buckets --query 'Buckets[?starts_with(Name,`docvault`)].Name' --output text
aws rds describe-db-clusters --query 'DBClusters[].DBClusterIdentifier' --output text
aws elasticache describe-replication-groups --query 'ReplicationGroups[].ReplicationGroupId' --output text
aws secretsmanager list-secrets --query 'SecretList[].Name' --output text
aws ec2 describe-vpcs --filters "Name=tag:Project,Values=docvault" --query 'Vpcs[].VpcId' --output text
aws iam list-roles --query 'Roles[?contains(RoleName,`docvault`)].RoleName' --output text
```
