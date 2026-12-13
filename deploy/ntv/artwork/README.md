# nTV 可选封面工具 / Optional artwork tools

这些程序用于服务端的隔离工作目录，Windows 便携包不会自动启用。保留原榜单生成器，发布前在调用方复核作品标识、榜单版本、来源权限和图片授权。

- 仅在有使用和缓存许可时启用。按 [TMDB 官方要求](https://developer.themoviedb.org/docs/faq) 在应用的“关于”或“致谢”中保留标志和声明。不要把令牌写进仓库、客户端、URL 或日志。
- `NTV_ART_SANDBOX` 指向一次性目录，放置精简的 `chart.json` 副本、用 SHA-256 命名的图片和空的 `.ntv-art-sandbox` 标记文件。仅复制标题、年份、类型、封面路径和版式等必要字段。不要挂载在线数据卷。单独设置 `NTV_ART_CACHE` 为受限缓存目录。
- `node deploy/ntv/artwork/worker.cjs audit` 只检查缓存。经授权后，可由受控调用方通过标准输入提供只读令牌给 `apply`。该模式会写入隔离副本和缓存，查询仅使用官方 API，图片请求不携带令牌。对同名不同年、多重匹配、下载损坏和非系统生成图片均保留原图。
- 退出码 0 表示正常结束，1 表示检查或执行中断，2 表示出现错误且未提交更新，3 表示部分成功。部分成功时须按作品复验，不可整体覆盖线上榜单。
- `cache_policy.py` 是独立的策略函数。默认仅生成计划。对专用目录执行清理前必须持有独占写锁，并传入全部在用和保护记录。默认从 896 MiB 尝试回收到 720 MiB，候选至少 30 天未修改。识别到损坏索引时停止。生产进程、定时器、登录配置和私有清单均由部署方自行管理。

## Offline checks / 离线复验

From the project root with the locked Node dependencies installed, run the following checks. They use temporary fixtures and require no credentials. Python 3.11 and Node 24 were used for verification.

```sh
node deploy/ntv/artwork/test-worker.cjs
python3 -B deploy/ntv/artwork/test_policy.py
node scripts/test-guest-list-health.cjs
```

These are optional server tools. Use a disposable, marked chart copy and a dedicated private cache. Never point the worker at a live data directory. Use only artwork you can lawfully cache and display. Pass the application read token through standard input only when needed. Validate each result and the current chart revision before publishing changes. The worker does not deploy, enable a timer, or update clients.
