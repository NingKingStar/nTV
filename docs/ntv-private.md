> 历史文档，仅适用于 1.0.8 R2 的独立服务端环境。当前 Windows 版本请看 [nTV 1.0.9](ntv-1.0.9.md)。发布客户端不会部署服务端。
> This document covers the separate 1.0.8 R2 environment. See [nTV 1.0.9](ntv-1.0.9.md) for the current Windows release. A client release does not deploy a server.

# nTV 1.0.8 R2 私用交付 / Private release

## 中文

### 安装与边界

解压整个 Windows x64 包，双击 `moontvplus.exe`。保留相邻的 `runtime` 和 VC 运行库。沿用 1.0.7 的正式 HTTPS 入口和用户资料，已有自定义实例会保留。未公开发布，未切换现网。旧镜像缺少首页点播处理器，客户端单独更新无法补齐它。旧服务没有私密协议时会提示不可用，不会把口令交给旧观影室。

### 服务端

先按[修订版部署说明](ntv-r2-deployment.md)核对服务版本、私密注入和入口隔离。保留 1.0.8 客户端。不要重新使用旧服务包。

1. 仅在获准的私网或 VPN 中部署。先备份 Redis、首页卷、代理和原镜像。隔离验证使用独立 Redis 与新目录。Windows 服务包自带 Next 生产构建与生产依赖，需 Node 24 x64 与独立 Redis。Linux 部署使用源码包根目录的 Dockerfile，在授权主机运行 `docker build -t ntv-private:1.0.8-r2 .`。仅映射 `127.0.0.1:18475:3000`，持久挂载首页目录。此处没有构建或运行 Linux 镜像。
2. 通过服务管理器注入环境，密钥不得进入命令历史、配置样例、代理日志或客户端。Windows 用 `NTV_SITE_OWNER` 指定站长并运行 `start-private.ps1`。容器使用 `USERNAME`、`NEXT_PUBLIC_STORAGE_TYPE=redis`，入口为项目的 `node start.js`。两者均需 `PASSWORD`、`REDIS_URL`、`CRON_PASSWORD`（至少 24 个随机 URL 安全字符）、`HOME_HERO_DIR`（可写持久绝对路径）、`HOME_HERO_PUBLIC_ORIGIN`（客户端使用的 HTTPS 站点根地址）、`HOME_HERO_CC0_CATALOG=0` 和 `DESKTOP_GUEST_SOURCE_KEYS`（逗号分隔的已获准普通源键）。沿用授权站点的源配置。不要将真实凭据复制给测试实例。
3. 默认关闭房间。经授权后设 `NTV_PRIVATE_ROOMS=true`、`WATCH_ROOM_ENABLED=true`、`WATCH_ROOM_SERVER_TYPE=internal`。Windows 脚本根据第一项设置后两项。关闭时同时关闭前两项。使用单个 Node 进程，保留内置 Socket.IO。私密模式不启动旧公开房间处理器，旧 Web 观影室不可用。重启清空房间。房号和至少 8 字口令分开发送。一次性入场票有效 30 秒，连接最长 15 分钟后重新认证，撤权会阻止续接。房主断线后成员暂停，保留房间 120 秒，主动退出立即解散。每房最多 12 人。成员自行请求已授权的普通源，无法访问时停止跟播。仅发送标识、集数、播放时钟与文字聊天，不发送媒体链接。请勿在聊天中粘贴私人资料。
4. 在已有私有 HTTPS 站点内核对 `private-routes.nginx.conf`，保留原访问限制、TLS 与转发策略。源树中的文件位于 `deploy/ntv`。优先将整个站点切到同一候选实例。若仅补旧镜像的点播，单独使用精确的 `location = /api/home-hero/play`，确保登录签名、Redis、用户授权、源键和榜单完全一致。新封面还需要候选的生成器、`/api/home-hero`、`/api/home-hero/account` 和哈希图片路径共用同一持久卷。保持 `/api/source-detail` 的逐用户校验与禁止缓存。房间走 `/api/private-room` 和 `/socket.io/?EIO=4&transport=websocket`，命名空间为 `/ntv`。专用 WebSocket 示例不支持轮询，已有 TV 或其他 Socket.IO 客户端时保留其兼容配置。禁止把房间暴露给公网。授权切换前在目标机运行 `nginx -t`，确认游客拒播和两账号权限差异。回退时恢复原代理、镜像和相应数据快照。
5. 站点管理员一次启用首页自动发布。可用已登录管理员的 `GET /api/admin/home-hero` 取得 revision 和 items，保留原 items 后向同一路径 POST revision、items、autoFill 和 autoPublish，后两项为 true。无需手动置顶。内置定时任务启动后及每小时检查，按 UTC 日更新。配置变更可在下一次合格刷新验证。未授权外图时保留完整本地图或生成中文文字封面。仅在许可范围内将 `image.tmdb.org` 或其他精确域名加入 `HOME_HERO_IMAGE_HOSTS`。复用服务端 `SiteConfig.TMDBApiKey`，无须提供给客户端。见[封面细则](home-hero-preflight.md)。TMDB API 使用权不代表所有图片都有再分发许可。署名见客户端设置的“关于”和 Web 版本信息。

### 验收

用独立 Redis 和合成 HLS 运行 `node scripts/check-home-hero.cjs <redis-server> <HLS目录>`。可将 `NTV_TEST_DIST` 指向解压的服务 app 目录，`NTV_NATIVE_ROOM_TEST` 指向本次 Rust 检查构建的 private_room 测试 EXE。只使用隔离副本。私密注入和授权测试参数见[复验矩阵](ntv-r2-deployment.md)。

- 全新资料首启，核对正式站点、全部已启用片源、六张推荐顺序和中文封面。在游客详情点播放应要求登录，授权后应看到首帧并听到声音。复查搜索、进度、字幕和全屏。
- 两个不同账号从顶栏“一起看”建房和加入。错误口令应拒绝，成员无法控制房主，换集、暂停、拖动、聊天和短时断网应恢复同步。受限账号不应获取受限剧集。
- 检查“关于”标识和声明、缩放与窄窗。自动验证覆盖合成输入、双原生进程和隔离启动。真实外站、生产切换、原生视听和交互需另验。

## English

### Installation and scope

Extract the entire Windows x64 package and open `moontvplus.exe`. Keep `runtime` and the VC runtime beside it. The 1.0.7 HTTPS default, local identity and saved custom instances carry over. No public release or live cutover occurred. A client update alone cannot supply the missing hero playback handler on the old image. Older servers show an unavailable message and receive no room passphrase through the legacy protocol.

### Server

Read the [R2 deployment notes](ntv-r2-deployment.md) for server selection, private injection and ingress isolation. Retain the 1.0.8 client and retire the previous server package.

1. Deploy only on an approved private network or VPN. Back up Redis, artwork, proxy and image first. Use separate Redis and directories for tests. The Windows server includes the production Next build and production dependencies. Supply Node 24 x64 and Redis. For Linux, run `docker build -t ntv-private:1.0.8-r2 .` at the source archive root on an authorized builder. Map only `127.0.0.1:18475:3000` and persist the artwork volume. No Linux image was built or run here.
2. Inject settings through the service manager. Keep credentials out of history, examples, proxy logs and clients. On Windows set `NTV_SITE_OWNER` and run `start-private.ps1`. Containers use `USERNAME`, `NEXT_PUBLIC_STORAGE_TYPE=redis` and the project entry `node start.js`. Both need `PASSWORD`, `REDIS_URL`, `CRON_PASSWORD` (at least 24 random URL-safe characters), `HOME_HERO_DIR` (persistent writable absolute path), `HOME_HERO_PUBLIC_ORIGIN` (client-facing HTTPS origin), `HOME_HERO_CC0_CATALOG=0` and `DESKTOP_GUEST_SOURCE_KEYS` (approved ordinary source keys separated by commas). Retain authorized site sources. Keep live credentials out of tests.
3. Rooms default to off. After approval set `NTV_PRIVATE_ROOMS=true`, `WATCH_ROOM_ENABLED=true` and `WATCH_ROOM_SERVER_TYPE=internal`. The Windows launcher derives the latter two from the first. Disable both flags together. Use one Node process with built-in Socket.IO. Private mode disables legacy public handlers and legacy web rooms. Restarting discards rooms. Share the ID and a passphrase of at least eight characters separately. Single-use tickets last 30 seconds. Connections reauthenticate after at most 15 minutes and revocation prevents renewal. Owner disconnect pauses peers for recovery for up to 120 seconds. Explicit departure ends the room immediately. Limit 12 members. Each resolves ordinary sources with their own entitlements. Denied access stops following. Only identifiers, episode, clock and text chat are shared. Keep private data out of chat.
4. Review `private-routes.nginx.conf` under `deploy/ntv` in the existing private HTTPS server. Preserve access controls, TLS and forwarding policy. Prefer switching the entire site to one candidate. For a playback-only bridge use just `location = /api/home-hero/play` with identical login signatures, Redis, user permissions, source keys and chart. New covers require the candidate generator, `/api/home-hero`, `/api/home-hero/account` and hashed images on the same volume. Preserve per-user checks and no-store on `/api/source-detail`. Rooms use `/api/private-room` and `/socket.io/?EIO=4&transport=websocket` with namespace `/ntv`. The dedicated WebSocket example excludes polling. Preserve compatible proxy settings for existing TV or other Socket.IO clients. Keep room access private. Run `nginx -t` on the target and verify guest denial and two distinct entitlements before authorized cutover. Restore proxy, image and matching data snapshot for rollback.
5. Enable automatic publishing once. An authenticated administrator can GET `/api/admin/home-hero`, preserve items and POST revision, items, autoFill and autoPublish to the same endpoint with both flags true. No pins required. Built-in cron checks on startup and hourly for UTC daily refreshes. Check changes on the next eligible refresh. Without approval, retain intact local art or generate typography. Add `image.tmdb.org` and other exact hostnames to `HOME_HERO_IMAGE_HOSTS` only within license terms. Reuse server-side `SiteConfig.TMDBApiKey`. See [artwork details](home-hero-preflight.md). API access does not confer general image redistribution rights. Credits appear in desktop About and web version information.

### Verification

Run `node scripts/check-home-hero.cjs <redis-server> <HLS-directory>` with isolated Redis and synthetic HLS. Optionally set `NTV_TEST_DIST` to the extracted server app directory and `NTV_NATIVE_ROOM_TEST` to the private_room test EXE produced by Rust checks. Use isolated copies only. See the [verification matrix](ntv-r2-deployment.md) for credential and entitlement checks.

- With a fresh profile check the official origin, all enabled sources, six ordered recommendations and Chinese artwork. Guest Play should prompt for login. Verify picture and sound after authorized login, search, resume, subtitles and full screen.
- Use two different accounts from the top bar. Verify creation, rejection of a wrong passphrase, joining, owner-only control, episode changes, pause, seek, chat and brief disconnect recovery. Restricted accounts must not receive restricted episodes.
- Check About branding, notice, scaling and narrow windows. Automation covers synthetic inputs, two native processes and isolated startup. Real origins, production cutover, native audiovisual playback and interaction require separate verification.

[TMDB attribution requirements / 署名要求](https://developer.themoviedb.org/docs/faq) · [Official logos / 官方标识](https://www.themoviedb.org/about/logos-attribution)

This product uses the TMDB API but is not endorsed or certified by TMDB.
