# DocVault – what it costs on AWS

This is the money side of `SETUP.md`: every service the stack creates, what it is billed for, and one
number you can plan with.

- **Region:** `ap-south-1` (Mumbai) — all prices below are that region's on-demand list price.
- **Currency:** USD, excluding tax. Indian accounts get **18% GST** added on the invoice.
- **Month:** 730 hours (365 × 24 ÷ 12).
- **Prices checked:** December 2026. AWS changes prices and the rupee–dollar rate moves; treat this as a
  close estimate, not a quote. Section 8 shows how to confirm it against your own account.

---

## 1. The headline

| What you are paying for | Per hour | Per month |
|---|---|---|
| **The stack as shipped** (`terraform.tfvars`: one Aurora instance, no public admin load balancer) | **≈ $0.60** | **≈ $439** |
| Same, plus the step-13.2 admin load balancer (`admin_ingress_domain` set) | **≈ $0.63** | **≈ $463** |
| Same, with a second Aurora instance (`db_instance_count = 2`) — what production wants | **≈ $0.93** | **≈ $679** |
| Same, while a demo is running (a few thousand requests, 20 GB through the NAT, 10 GB served) | **≈ $0.64** | **≈ $469** |

So **one hour of the platform existing costs about 63 cents.** Traffic is not what makes it expensive:
Aurora, the two load balancers, the NAT gateway and the always-on containers are. A spike that adds one
more `document-service` and one more `user-service` task, for that hour, adds about **8 cents**.

> **Why the price barely changes with users:** Fargate, Aurora, the load balancers and the NAT gateway
> bill *for existing*, per second/hour, not per request. Requests only start to matter past roughly a
> million a month.

---

## 2. What runs every hour (fixed cost)

These are charged while the resource exists, whether or not anyone visits the site.

| Service | What is running | Rate (ap-south-1) | Per hour |
|---|---|---|---|
| **ECS on Fargate** | 6 tasks: user 0.5 vCPU/1 GB, document 1/2, content 0.25/0.5, admin-service 0.25/0.5, admin-web 0.25/0.5, grafana 0.5/1 | $0.04254 per vCPU-hour + $0.004671 per GB-hour | **$0.1427** |
| **Aurora MySQL** | 1 × `db.r6g.large` writer (2 vCPU, 16 GB) | $0.2945 per instance-hour | **$0.2945** |
| **ElastiCache Redis** | 2 × `cache.t3.micro` (Multi-AZ replication group) | $0.0210 per node-hour | **$0.0420** |
| **Application Load Balancer (API)** | internal, behind the API Gateway VPC link | $0.0239 per hour + LCUs | **$0.0239** |
| **Application Load Balancer (admin)** | only if `admin_ingress_domain` is set, plus one public IPv4 per AZ (2) | $0.0239 per hour + LCUs, $0.0050 per public IPv4-hour | **$0.0339** |
| **NAT gateway** | 1, for all outbound traffic (ECR pulls, logs, secrets, S3, SES, AMP) | $0.0560 per hour | **$0.0560** |
| **Public IPv4** | the NAT gateway's elastic IP | $0.0050 per hour | **$0.0050** |
| **Bastion EC2** | 1 × `t3.micro`, private, SSM tunnel endpoint only | $0.0112 per hour | **$0.0112** |
| | | **Subtotal** | **$0.6092** with the admin load balancer, **$0.5753** without it |

Notes that matter:

- **Fargate bills the task size, not the usage.** `document-service` at 1 vCPU/2 GB costs four times
  `content-service` whether it is busy or idle. Lowering `services` in `terraform.tfvars` cuts the line
  directly (per-task prices are in section 5).
- **Spot is already used** for the API services (`spot_weight`): Fargate Spot is up to ~70% cheaper and
  ECS mixes it with on-demand. The numbers above are the on-demand ceiling; a quiet hour with Spot
  capacity is a few cents cheaper.
- **Admin load balancer is optional.** Leaving `admin_ingress_certificate_arn = ""` (or the domain
  empty) removes $0.0339/hour (≈ $24.75/month) because nothing is created at all, and the admin tools
  stay on the SSM tunnel. An internet-facing load balancer gets a public IPv4 address in every enabled
  AZ, and AWS bills those separately since 2024.
- **A healthy stack never scales on its own.** Extra tasks appear only above 70% CPU / 80% memory and
  cost the per-task prices in section 5.

---

## 3. What is billed monthly (converted to an hourly share)

Storage and fixed monthly items, divided by 730. The volumes are what a small install actually uses;
they are assumptions, not limits.

| Item | Assumed volume | Rate | Per month | Per hour |
|---|---|---|---|---|
| **Aurora storage** | 30 GB working set (schema + seed + document metadata; files live in S3) | $0.11 / GB-month | $3.30 | $0.0045 |
| **Aurora I/O** | 1 million requests (idle/small traffic) | $0.22 / million | $0.22 | $0.0003 |
| **Bastion root disk** | 8 GB gp3 | $0.0912 / GB-month | $0.73 | $0.0010 |
| **S3** | 6 GB (documents + frontend artifacts) | $0.025 / GB-month | $0.15 | $0.0002 |
| **ECR** | 5 GB of images (7 repositories, 40 tags each max) | $0.10 / GB-month | $0.50 | $0.0007 |
| **CloudWatch Logs** | 2 GB ingested, 5 GB stored (90-day retention) | $0.63 / GB in, $0.03 / GB-month stored | $1.41 | $0.0019 |
| **Secrets Manager** | 3 secrets (`app`, `smtp`, `grafana`) | $0.40 / secret-month | $1.20 | $0.0016 |
| **KMS** | 2 customer keys (documents, data-at-rest) | $1.00 / key-month | $2.00 | $0.0027 |
| **CloudWatch alarms** | 14 (5xx and unhealthy per LB target group, CPU per service, Aurora, Redis, API) | $0.10 / alarm-month | $1.40 | $0.0019 |
| **Amazon Managed Prometheus** | ~1,000 active series scraped every 30 s ≈ 86 M samples | $0.90 / 10 M samples | $7.78 | $0.0107 |
| **Amplify Hosting** | 1 GB stored on the CDN | $0.023 / GB-month | $0.02 | $0.0000 |
| | | **Subtotal** | **$18.71** | **$0.0256** |

**Total: $0.6092 + $0.0256 ≈ $0.63 per hour → $463 per month** with the admin load balancer,
$439 without it.

> **Aurora storage cannot be sized.** There is no "30 GB" setting in Terraform, by design: the cluster
> starts around 10 GiB and grows by itself (in 10 GiB steps, up to 128 TiB), and you pay for what is
> actually stored. The 30 GB above is the **planning working set** for the schema, the seed content and
> the document metadata — plan for it in the bill, do not expect to find it in the console.

Two items in that table are worth watching:

- **Prometheus** is the only per-series charge in the stack. Every task writes its own scraped samples
  to AMP. The estimate assumes ~250 series per API task (`/metrics` from the instrumentator), 4 tasks,
  30-second scrape interval → 86.4 M samples/month → $7.78. Double the series and it doubles; the
  formula is `series × 86,400 × $0.90/10,000,000` per month. The sidecar is already
  `essential = false` (a metrics crash never restarts the API task), which says nothing about cost —
  only removing it from the task definition does.
- **CloudWatch Logs** grow with traffic and with `log_retention_days` (default 90). Ingestion is the
  expensive half: dropping logs to debug level is worth more than shortening retention.

---

## 4. What is billed per use (near zero while idle)

| Meter | Rate | A light month |
|---|---|---|
| **API Gateway HTTP API** | $1.00 per million requests (512 KB units; a 9 MB upload counts as 18) | 50,000 requests = $0.05 |
| **ALB capacity (LCU)** | $0.008 per LCU-hour; 1 LCU ≈ 25 new conn/s, 3,000 active/min, 1 GB/hour, 1,000 rules/s | ~0.5 LCU average = $2.92 |
| **NAT data processing** | $0.056 per GB through the gateway | 20 GB = $1.12 |
| **Internet egress** | ~$0.086 per GB out of the region | 10 GB = $0.86 |
| **Amplify builds** | $0.01 per build minute | 20 minutes = $0.20 |
| **Amplify transfer** | $0.15 per GB served | 2 GB = $0.30 |
| **Amazon SES** | $0.10 per 1,000 emails | 500 emails = $0.05 |
| **Secrets Manager API calls** | $0.05 per 10,000 calls (each task fetches the runtime secret once per boot; cached) | ~$0.00 |
| **AMP queries** | $0.10 per 1 billion samples processed | a few dashboards = $0.01 |

A light month adds roughly **$5.50**, i.e. **$0.0076/hour**. The amplitude here is small until you serve
real document traffic — uploads are the fastest-growing line (S3 + API Gateway units + NAT processing +
egress).

---

## 5. What moves the number

Each row is a change you can see in `terraform.tfvars` or in the ECS console.

| Change | Cost impact |
|---|---|
| One extra `document-service` task (autoscaling adds these under load) | +$0.0519/hour (+$37.9/month) |
| One extra `user-service` or `grafana` task | +$0.0259/hour (+$18.9/month) |
| One extra `content-service`, `admin-service` or `admin-web` task | +$0.0130/hour (+$9.5/month) |
| A second Aurora instance (`db_instance_count = 2`) — Multi-AZ read replica, what production wants | +$0.2945/hour (+$215/month) |
| Turning on the admin load balancer (`admin_ingress_domain` + certificate ARN), including its public IPv4s | +$0.0339/hour (+$24.75/month) |
| A second NAT gateway (one per AZ, the usual production fix) | +$0.056/hour (+$40.9/month) |
| `enable_dr = true` (Aurora Global Database secondary + S3 replication in `ap-southeast-1`) | ≈ +$0.30/hour (+$220/month) — same instance class again |
| Bigger database (`db.r6g.xlarge`) | +$0.2945/hour (+$215/month) |
| Dropping the tunnel instance (`enable_bastion = false`, safe when the admin load balancer is up) | −$0.0112/hour (−$8.9/month with its disk) |

---

## 6. What is free, and what is not in this estimate

**Free (or included):**

- **ACM certificate** for `admin.`/`grafana.` — public certificates are free, you pay for the load balancer. It is requested and renewed by hand in ACM (`SETUP.md`, step 13.2), so it adds no line to the bill.
- **Cloud Map** service discovery, the ECS cluster itself, security groups, route tables, the internet
  gateway, VPC flow logs being *delivered* (the log ingestion line above covers it).
- **Amplify's own HTTPS certificate** for the website — no ACM, no CloudFront bill of your own.
- **No Route 53** (DNS stays at GoDaddy), **no WAF**, **no VPC endpoints**, **no CloudFront distribution**.
- **SNS email notifications** for alarms — effectively $0 at this volume.

**Not included, and can show up on the invoice:**

- **GST (18%)** for Indian accounts.
- **Data transfer out** beyond the assumption in section 4; the first GBs are not free in this region.
- **S3 request charges** (PUT/GET per 1,000), **S3 versioning/old versions**, and documents archived to
  Glacier if you add lifecycle rules.
- **Aurora backup storage** beyond the cluster size (kept 1–35 days; free up to your storage size).
- **CloudTrail data events**, GuardDuty, Security Hub and similar account-level services — off by
  default, charged if you switch them on.
- **Extended support** for an old Aurora engine version if your cluster stays on one.
- **Anything created by hand** in `SETUP.md` steps 5 and 13.2: SES is $0.10/1,000 emails, GoDaddy DNS is
  part of the domain price, and the ACM validation records are free.

---

## 7. Free tier, honestly

Accounts created after **15 July 2025** no longer get the old 12-month list; they get a credit (about
$100, plus up to $100 for activities) and then pay list prices. The legacy free tier items that do
still exist — 750 hours of `t3.micro`, 5 GB of CloudWatch Logs — are small compared with Aurora, which
has **no free tier**. Do not plan on the stack being free for a month.

---

## 8. How to check this against your own account

1. **Before applying:** `terraform plan` shows exactly what will exist; compare that list with the
   tables above. Anything you add (a second NAT, a read replica) is one more row.
2. **After applying, read the bill:** Cost Explorer → **Group by: Service**, filter `Region =
   ap-south-1`. The first full day is enough to see Aurora and Fargate; the load balancers and NAT show
   as **EC2-Other** and **VPC**.
3. **Watch the two surprises** people hit: `EC2-Other` (NAT processing + ALB hours + EBS) and
   `CloudWatch` (log ingestion from a chatty service).
4. **Set an alarm:** Billing → **Budgets → Create budget → Zero-spend or monthly cost budget** at, say,
   $600 with an 80% alert. It is free and it is the only guard against forgetting the stack.
5. **Before quoting a number to someone,** rebuild it in the [AWS Pricing Calculator](https://calculator.aws/)
   with this region — it follows list prices within days of any change.

---

## 9. Making it cheaper without losing anything

| Lever | Saving | Trade-off |
|---|---|---|
| Keep the stack destroyed when not demoing (Appendix C, `SETUP.md`) | the whole amount | nothing is online |
| `admin_ingress_certificate_arn = ""` (keeps the domain but drops the load balancer) | ≈ $25/month | admin console only through the SSM tunnel |
| `db_instance_count = 1` (already the shipped value) | ≈ $215/month | no read replica; a single-AZ writer |
| Cheaper Aurora class (`db.t3.medium`) | ≈ $150/month | slower, burstable, capacity issues in `ap-south-1a` |
| `enable_bastion = false` (safe once the step-13.2 admin load balancer works) | ≈ $9/month | no break-glass tunnel if the load balancer or DNS breaks |
| Drop the `grafana` container and read AMP through the console | ≈ $19/month | no dashboards |
| Reduce `log_retention_days` from 90 to 14 | a few dollars | shorter log history for debugging |
| One NAT gateway (already the case) | $41/month vs two-AZ setup | outbound traffic crosses AZs if the NAT's AZ fails |

The single biggest saving is not tuning: it is **destroying the stack** when you are done
(`SETUP.md`, Appendix C). Aurora, the load balancers and the NAT gateway start billing again the moment
`terraform apply` recreates them, and the load balancer/NAT hours are billed in full even for a partial
hour.
