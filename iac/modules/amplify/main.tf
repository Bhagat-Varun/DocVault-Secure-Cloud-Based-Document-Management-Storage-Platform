# The public entry point is ONE Amplify app (React build) that rewrites /api/*
# to the HTTP API. Website and API therefore share one origin: first-party
# cookies, no CORS, and no CloudFront distribution of our own to create or
# maintain. Amplify's managed domain already runs on CloudFront.
#
# The custom domain is NOT managed here: the domain is registered at GoDaddy and
# its DNS stays there, so you add it once in the Amplify console and Amplify
# issues the certificate (SETUP.md, step 12).
resource "aws_amplify_app" "web" {
  name     = "${var.name_prefix}-web"
  platform = "WEB"

  # /api/* is proxied by Amplify to the HTTP API, which forwards to the
  # internal ALB through the VPC link.
  custom_rule {
    source = "/api/<*>"
    target = "${var.api_endpoint}/api/<*>"
    status = "200"
  }

  custom_rule {
    source = "</^[^.]+$|\\.(?!(css|gif|ico|jpg|js|png|txt|svg|woff|woff2|ttf|map|json|webp|mp4|webmanifest)$)([^.]+$)/>"
    target = "/index.html"
    status = "200"
  }
}

resource "aws_amplify_branch" "main" {
  app_id            = aws_amplify_app.web.id
  branch_name       = "main"
  stage             = "PRODUCTION"
  enable_auto_build = false
}
