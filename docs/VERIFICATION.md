# Verification record

Verified locally on December 6, 2026 (America/Chicago).

| Check | Result |
| --- | --- |
| Dependency installation / audit | Installed successfully; npm reported zero known vulnerabilities at the time of installation |
| Node tests | 2 tests passed: auth/input rejection before DB calls; generic connection-error response without secret leakage |
| Docker production image | Built successfully from Node 24 Alpine with `npm ci --omit=dev` |
| Container runtime identity | uid 1000 (`node`), non-root |
| Docker health | API and PostgreSQL containers reported healthy |
| Local HTTP integration | All 13 checks passed, including live PostgreSQL create/read/update/delete, missing/wrong keys, bad input, and not-found behavior |
| Controlled error routes | Authenticated API error returned 500; refused database demonstration returned 503 and logged `db_connection_failure` |
| Local database TLS | Disabled for local PostgreSQL only; no claim of verified RDS TLS yet |
| Infrastructure JSON generation | Bootstrap: 2 resources; application: 27 resources; both under the inline CloudFormation size limit |
| CloudFormation local schema validation | cfn-lint 1.61.0: 0 errors, 0 warnings, 0 informational messages for bootstrap, application, and an offline generated monitoring fixture |
| Selected infrastructure security checks | cfn-guard 3.4.0: 0 violations across six official AWS registry checks; non-applicable resource types skipped normally |
| AWS service-side template validation | Blocked: `cloudformation:ValidateTemplate` denied |
| AWS deployment preflight | Blocked: `ec2:DescribeAvailabilityZones` denied |
| Live RDS / Beanstalk | Deployed December 7, 2026; application stack CREATE_COMPLETE and Beanstalk health Ok |
| Remote API integration | All 13 HTTP checks passed against the AWS endpoint, including live CRUD queries and verified RDS TLS |
| Live database proof | `/db-check` returned connected true, database tasksdb, tls true, and server time 2026-12-07T06:20:21.038Z |
| CloudWatch deployment | Monitoring stack CREATE_COMPLETE; dashboard, four alarms, database-failure metric filter and encrypted SNS topic created |
| Alarm breach / notification demonstrations | Not yet performed; do not claim alarm triggers or email delivery have been verified |
| GitHub repository | Public: https://github.com/madoxhankins-lang/dockerized-backend-eb-rds |
| Video | Not created or submitted |

The configured CLI region was `us-east-2`. CLI permissions were limited, so deployment used the signed-in AWS console through computer use. A new private, encrypted, versioned source bucket was created, the application and monitoring templates were uploaded through S3, and the two CloudFormation stacks completed successfully. The existing older application and database were kept separate. New database ingress was verified as PostgreSQL port 5432 from the application's security group only, and RDS was not publicly accessible.

The validators were run after user approval, without installing them globally. cfn-lint ran in a disposable Python container; cfn-guard was downloaded from its official 3.4.0 GitHub release, and its SHA-256 matched the published release asset digest. The six security rules are included with their pinned upstream commit and license in `infra/guard-rules`.

The monitoring schema check used explicit offline sample ASG/ALB/log identifiers to exercise template generation. No monitoring resources were deployed, and this does not validate real metric availability, log ingestion, alarm transitions, or SNS delivery. The Guard subset does not cover every monitoring resource or establish comprehensive compliance.

Live API: http://tasks-assignment-web.eba-qmyhgb3u.us-east-2.elasticbeanstalk.com/

The live API screenshot was captured from the ChatGPT browser displaying the actual AWS endpoint and its `API is running!` JSON response. Next: demonstrate alarm transitions and record the required video. The HTTP demo is restricted to the configured client IP, so outside viewers may need the video or an explicitly approved networking change. Demo routes are currently enabled for the protected alarm demonstrations; disable DemoMode after recording. Email subscriptions have not been configured or confirmed.
