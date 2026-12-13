> 历史文档，仅适用于 1.0.8 R2 的独立服务端环境。当前 Windows 版本请看 [nTV 1.0.9](ntv-1.0.9.md)。发布客户端不会部署服务端。
> This document covers the separate 1.0.8 R2 environment. See [nTV 1.0.9](ntv-1.0.9.md) for the current Windows release. A client release does not deploy a server.

# nTV 1.0.8 R2 服务端部署与复验 / Server deployment and verification

## 中文

**适用范围**　配套客户端仍为 Windows x64 1.0.8。仅使用 R2 服务端。旧包在页面和管理接口中返回了测试配置值，并会丢弃带点的片源标识。旧服务若曾配置真实密钥，应由站点负责人评估既往暴露，在私密渠道轮换后清理受影响的页面缓存。不要将密钥、解密后的备份、日志或浏览器抓包发给他人。

### Linux Docker

1. 对照交付目录中的 `SHA256SUMS.txt` 校验 ZIP，解压至全新目录。在独立授权的 Linux x86-64 构建机，从含 Dockerfile 的目录执行下方构建命令。用原锁文件和固定基础镜像。运行时配置与密钥始终放在构建上下文之外。不要在生产机编译。
2. 在获准构建机上，可用 Bash 运行 `bash scripts/ci/smoke-linux-candidate.sh ntv-private:1.0.8-r2 <已建的证据目录>`。需要 Docker、OpenSSL、jq 及获取固定 Redis 测试镜像的权限。它只覆盖基础容器与数据链路，房间与凭据另按下表验证。通过受控渠道将验证后的镜像载入目标环境。准备受限的绝对路径文件，用服务管理器设置 `NTV_RUNTIME_ENV` 指向它。文件按每行 `NAME=value` 设置站长 `USERNAME`、`PASSWORD`、容器可达的独立 `REDIS_URL`、`CRON_PASSWORD`、`HOME_HERO_PUBLIC_ORIGIN` 和 `DESKTOP_GUEST_SOURCE_KEYS`。格式和授权要求见[服务端说明](ntv-private.md)。本示例复用外部 Redis，未创建数据库或账号。演练用隔离数据，不要连接生产 Redis。
3. 从源码包根目录检查 Compose。仅在获准的隔离主机启动。第一条命令只用于构建机。后两条默认使用本地镜像、外部 Redis、持久卷和回环端口。不要输出展开的 Compose 配置。服务端监听容器内 3000，宿主仅开放 `127.0.0.1:18475`。避免把容器接入其他用户可达的网络。限制对 Docker 和运行时文件的读取。

```sh
docker build --platform linux/amd64 -t ntv-private:1.0.8-r2 .
docker compose -p ntv-r2 -f deploy/ntv/compose.private.yaml config -q
docker compose -p ntv-r2 -f deploy/ntv/compose.private.yaml up -d --no-build
```

### 凭据与封面

- 推荐将单独的 v3 密钥文件只读挂载。将 `NTV_TMDB_FILE` 设为构建目录外的绝对文件路径，确保仅受信的部署人员和容器运行用户可读，默认 UID/GID 为 1001。给两条 Compose 命令的 `-f deploy/ntv/compose.private.yaml` 后面追加 `-f deploy/ntv/compose.tmdb-file.yaml`。文件仅含值，最多 4096 字节。替换宿主文件后重新创建容器再核验。
- 服务端依次使用 `TMDB_API_KEY_FILE`、私有环境变量 `TMDB_API_KEY`、原有 Redis 配置 `SiteConfig.TMDBApiKey`。指定的文件缺失、不可读、空白或过大时停用 TMDB。环境变量对特权进程检查可见。不要用前端变量、构建参数、命令行明文或公开代理。运行时覆盖不会写回站点。受管密钥忽略管理页里的 API 代理设置，仅使用受信的服务端代理环境或官方直连。首页元数据直连 TMDB。不要记录含查询串的上游请求。
- 管理读取只返回 `TMDBConfigured` 布尔值，表示存在非空配置，无法证明密钥获准访问。留空保存、仅空格或缺省都保留已存值。明确填入新值才会更新旧站点字段。迁移导出排除该字段，导入空值会保留目标站点原值。重建或迁移时另行配置私密注入。若要彻底停用已有值，可指定受控的空白密钥文件，另由授权管理员处理旧存储。
- 未获图片使用授权时不填 `HOME_HERO_IMAGE_HOSTS`。新作品生成本地 1280×720 文字横图。仅在许可后加入 `image.tmdb.org` 或其他获准的精确图片主机。保持原有普通源和用户授权。启用自动发布一次，后续刷新可替换文字图。见[封面规则](home-hero-preflight.md)。

### 入口与回退

- 公开入口使用 `deploy/ntv/public-deny-rooms.nginx.conf` 拒绝票据和 Socket.IO。它会阻止同一路径的电视遥控。若有其他用途，隔离到独立受控入口。默认保持两个房间开关和电视模式关闭。未具备受信私网或 VPN 时不要启用。
- 私网获准后，在单独副本的 Compose `environment` 中同时改为 `NTV_PRIVATE_ROOMS=true` 与 `WATCH_ROOM_ENABLED=true`，保持 `WATCH_ROOM_SERVER_TYPE=internal`。Compose 显式设置优先于环境文件。保留上游访问限制，审阅 `deploy/ntv/private-routes.nginx.conf` 后运行 `nginx -t`。只补首页点播时仅采用精确的 `/api/home-hero/play` 块。不要用该方法混接不同的登录、授权或榜单数据。
- 房间基于单 Node 进程。每张一次性票按登录用户的可用普通源授权。片源键限 1 至 96 个 ASCII 字母、数字、下划线、连字符和分段点号，禁止空段。视频 ID 仍不允许点号。每个账号独立解析。权限变化影响之后的详情请求和新票，已建立连接的标识权限快照最长 15 分钟。紧急撤销时先封闭入口并重启私密进程，已建立的房间会消失。
- 切换前备份代理、镜像、Redis 和首页卷。出现异常先拒绝房间路由，停止候选实例，恢复经核验的安全版本与匹配快照。避免恢复会回显凭据的旧服务。不要删除数据卷。此交付没有操作现网。

### 复验矩阵

从带测试依赖的隔离源码根目录运行 `scripts/check-home-hero.cjs`。输入独立 Redis 可执行文件和测试 HLS 目录，将交付目录 `evidence/synthetic-hls.zip` 解压到新目录，传入含 `index.m3u8` 的目录。完整 Git 变更包提供生成器 `apps/desktop-nsh/scripts/generate-media.mjs`。如需重新生成，使用带 libx264 的 FFmpeg，在空白临时工作目录先创建 `docs` 和 `.runtime`，用 Node 运行该生成器的绝对路径，使用输出的 `media/ts`。生产模式设置 `NTV_TEST_DIST` 指向独立构建后的应用目录。不得在带真实环境文件的目录测试。每次只用一个参数。

| 参数 | 预期 |
| --- | --- |
| 无参数模式、`--mounted`、`--stored` | 分别验证环境、文件和旧配置。随机无效标记不出现在 HTML、RSC、接口、解密后的迁移导出、错误或服务日志。25 个合成带点标识通过，未授权和畸形输入被拒绝 |
| `--no-hosts` | 首页刷新不访问 TMDB 元数据或外图，生成六张不同的 WebP |
| `--closed`、`--stale-flag` | 默认关闭或残留旧开关时，拒绝票据和传输握手 |
| `--serve` | 保持回环测试服务，按回车退出。仅用于本机隔离联调 |

另需在获准环境手验真实媒体、图片许可、界面和双机断线恢复，详见[验收](ntv-private.md)。

## English

**Scope**　Keep Windows x64 client 1.0.8 and use the R2 server. The previous package returned a test configuration value in pages and admin responses and dropped dotted source identifiers. If a real credential was ever configured on an affected deployment, the site owner should assess past exposure, rotate privately and purge affected page caches. Keep keys, decrypted backups, logs and browser captures private.

### Linux Docker

1. Compare the ZIP with `SHA256SUMS.txt` and extract into a new directory. Use a separate authorized Linux x86-64 builder and the original Dockerfile, lockfile and pinned base. Keep all secrets and runtime settings outside the build context. Do not build on the production server.
2. On an approved builder, run `bash scripts/ci/smoke-linux-candidate.sh ntv-private:1.0.8-r2 <existing-evidence-directory>` with Bash, Docker, OpenSSL, jq and permission to retrieve the pinned Redis fixture. It checks basic container and data flows. Verify rooms and credentials separately as below. Transfer and load the verified image through a controlled channel. Use a service manager to set `NTV_RUNTIME_ENV` to an absolute, restricted file with one `NAME=value` per line. Supply the owner `USERNAME`, `PASSWORD`, a container-reachable isolated `REDIS_URL`, `CRON_PASSWORD`, `HOME_HERO_PUBLIC_ORIGIN` and `DESKTOP_GUEST_SOURCE_KEYS`. See [server settings](ntv-private.md) for formats and permissions. This example uses external Redis. It provisions no database or account. Keep rehearsals off production Redis.
3. From the archive root, use the first command on the builder. Validate Compose and start only on an approved isolated host. The example uses a local image, external Redis, a persistent volume and loopback binding. Avoid printing the expanded configuration. Port 3000 in the container maps only to `127.0.0.1:18475`. Isolate the container network and restrict access to Docker and runtime files.

```sh
docker build --platform linux/amd64 -t ntv-private:1.0.8-r2 .
docker compose -p ntv-r2 -f deploy/ntv/compose.private.yaml config -q
docker compose -p ntv-r2 -f deploy/ntv/compose.private.yaml up -d --no-build
```

### Credentials and covers

- Prefer a read-only private v3 key file. Set `NTV_TMDB_FILE` to an absolute file outside the build directory. Limit access to trusted deployment staff and the runtime user, UID/GID 1001 by default. Append `-f deploy/ntv/compose.tmdb-file.yaml` immediately after `-f deploy/ntv/compose.private.yaml` in both Compose commands. Supply only the value, up to 4096 bytes. Recreate and recheck the container after replacing the host file.
- Server precedence is `TMDB_API_KEY_FILE`, private `TMDB_API_KEY`, then the stored Redis setting `SiteConfig.TMDBApiKey`. A missing, unreadable, blank or oversized configured mount disables TMDB. Privileged inspection can expose environment variables. Avoid public variables, build arguments, plaintext command lines and public proxies. Runtime values never overwrite site storage. Managed credentials ignore editable API proxies, using trusted server proxy settings or the official endpoint. Hero metadata uses TMDB directly. Disable upstream query logging.
- Admin reads report only the `TMDBConfigured` flag for the key. Presence does not verify API access. Missing, empty or whitespace-only updates preserve the stored value. Only an explicit nonempty replacement updates it. Migration exports omit it. An empty import preserves the destination value. Configure private injection separately for rebuilds and migrations. To disable a stored credential, a controlled empty key file can block its use pending authorized storage maintenance.
- Omit `HOME_HERO_IMAGE_HOSTS` without permission to use remote images. New works receive local 1280×720 title cards. Add `image.tmdb.org` or other exact authorized image hosts only with permission. Retain ordinary sources and per-user entitlements. Enable automatic publication once. Later refreshes can replace generated covers. See [artwork rules](home-hero-preflight.md).

### Ingress and rollback

- Use `deploy/ntv/public-deny-rooms.nginx.conf` on public ingress to deny tickets and Socket.IO. This blocks TV remote traffic on the same path. Isolate other uses behind a separate controlled origin. Leave both room flags and TV mode off without an approved private network or VPN.
- After private access is approved, edit a separate Compose copy under `environment` to set both `NTV_PRIVATE_ROOMS=true` and `WATCH_ROOM_ENABLED=true` with `WATCH_ROOM_SERVER_TYPE=internal`. Explicit Compose values override the environment file. Preserve access restrictions, review `deploy/ntv/private-routes.nginx.conf` and run `nginx -t`. For playback only use the exact `/api/home-hero/play` block. Keep authentication, entitlements and chart data consistent.
- Use a single Node process. Single-use tickets grant the signed-in user's available ordinary sources. Source keys accept 1–96 ASCII letters, digits, underscores, hyphens and dots between nonempty segments. Video IDs still reject periods. Accounts resolve independently. Entitlement changes apply to subsequent details and new tickets. Established source grants last at most 15 minutes. For immediate revocation block ingress and restart the private process. This clears rooms.
- Back up the proxy, image, Redis and artwork volume before cutover. On failure block room routes, stop the candidate and restore a verified safe version with matching snapshots. Avoid restoring a credential-exposing server. Preserve data volumes. This delivery made no live changes.

### Verification matrix

Run `scripts/check-home-hero.cjs` from an isolated source root with test dependencies. Pass an independent Redis executable and synthetic HLS directory. Extract the delivery's `evidence/synthetic-hls.zip` into a fresh folder and pass the directory containing `index.m3u8`. To regenerate with FFmpeg including libx264, create `docs` and `.runtime` inside a fresh scratch directory. From there run Node with the absolute path of `apps/desktop-nsh/scripts/generate-media.mjs` in the full Git bundle and use the resulting `media/ts`. Set `NTV_TEST_DIST` to a separate built application directory for production-mode checks. Keep real environment files out of test directories. Use one option per run.

| Option | Expected result |
| --- | --- |
| No option, `--mounted`, `--stored` | Exercise private environment, file and stored settings. Disposable invalid markers absent from HTML, RSC, APIs, decrypted migration export, errors and server logs. Accept 25 synthetic dotted IDs and deny unauthorized or malformed inputs |
| `--no-hosts` | No TMDB metadata or image requests during refresh. Six distinct WebP title cards |
| `--closed`, `--stale-flag` | Deny ticket and handshake when disabled or a legacy enable flag remains |
| `--serve` | Keep loopback test servers running until Enter for local verification |

Check real media, image permissions, visual behavior and two-PC recovery separately in an approved environment. See [acceptance steps](ntv-private.md).
