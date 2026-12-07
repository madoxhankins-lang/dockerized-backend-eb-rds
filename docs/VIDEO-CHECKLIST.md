# Recording and submission checklist

Record only after live AWS deployment, remote tests and alarms have been verified. A local Docker demo alone does not satisfy the assignment's AWS requirements. This file is a recording guide, not a claim that the cloud work has happened.

1. **Backend deployment:** Show the Elastic Beanstalk environment, its Docker AL2023 platform, healthy status, deployed application version, and live `/health` response. Briefly show the Dockerfile's non-root user and exposed port 3000.
2. **RDS integration:** Show the PostgreSQL RDS instance as Available. Run the remote smoke test and show `/db-check` returning `connected: true`, `database: tasksdb`, a live timestamp and `tls: true`. Create a task and read it back. Keep API keys and secret values off the recording.
3. **Security:** Show the RDS instance is not publicly accessible and its security-group port 5432 source is the Beanstalk application security group. Show application port 80 accepts only the ALB security group. Show the instance profile and its scoped source/log/secret permissions and the separate Beanstalk health service role. Show missing and wrong API keys return 401. From your laptop, `Test-NetConnection RDS_HOSTNAME -Port 5432` should fail; combine this with the private flag and SG rule because a timeout alone does not prove which control blocked it.
4. **Metrics and alarms:** Show the dashboard populated by real requests, then all four configured alarms. Explain that the CPU threshold is greater than 70% for five minutes. Show the SNS subscription confirmed if demonstrating email delivery.
5. **Alarm evaluation:** Enable protected demo routes temporarily by redeploying with `$env:DEMO_MODE='true'`. Send an authenticated `POST /demo/error` to create a real target 500, then `POST /demo/db-failure` to exercise an actual refused connection to a closed local port. That connection is a controlled failure demonstration, not an RDS outage. Verify corresponding CloudWatch metric datapoints, ALARM transitions and alarm history. Allow several minutes for log ingestion/evaluation. Send healthy requests and show recovery. Redeploy with demo mode false afterward.

PowerShell demo requests (do not display the API key):

```powershell
$headers = @{ 'x-api-key' = $env:API_KEY }
# Invoke-WebRequest will report the expected 500 / 503 responses as errors.
Invoke-WebRequest "$env:BASE_URL/demo/error" -Method Post -Headers $headers
Invoke-WebRequest "$env:BASE_URL/demo/db-failure" -Method Post -Headers $headers
```

For CPU, the shortest safe classroom demonstration is to show the configured threshold and separately demonstrate the notification action using:

```powershell
aws cloudwatch set-alarm-state --alarm-name tasks-assignment-HighCPU --state-value ALARM --state-reason 'Manual notification demonstration, not a CPU threshold breach' --region us-east-2
```

Label this explicitly as a **manual alarm-action test**. It does not prove the five-minute CPU condition occurred; automatic evaluation may quickly reset it. If your instructor requires a real CPU breach, generate controlled CPU load only in this disposable environment for more than five minutes, observe the EC2 metric over 70%, and remove the load immediately afterward. Do not describe a forced alarm state as a real CPU incident.

Keep the video focused (roughly 5–8 minutes unless your course guidelines specify otherwise). The supplied assignment does not contain separate Video Submission Guidelines, so check Blackboard for any length/visibility requirements. Use a shareable video link that the instructor can open without requesting permission.

After actual deployment and verification, adapt this Blackboard description:

> This video demonstrates my Dockerized Node.js task API deployed on AWS Elastic Beanstalk with live PostgreSQL queries on Amazon RDS. It shows the security groups and IAM roles, CloudWatch metrics and alarm tests, successful CRUD operations, and blocked unauthorized API requests.

Attach the source ZIP or a repository link. Include the README, source, Dockerfile, lockfile, `.ebextensions`, infrastructure templates, and scripts. Exclude `.env`, access keys, API keys, passwords, and `node_modules`. Do not claim the assignment is complete until your real recording and accessible video link exist.
