# 数有方 · 研习空间部署配置

## Nginx

将 `nginx/shuyoufang-rate-zones.conf` 安装到 `/etc/nginx/conf.d/`。将另外两个配置安装到 `/etc/nginx/snippets/`。在站点的 HTTPS `server` 内加入 `include snippets/shuyoufang-security.conf;`。已有 `add_header` 的子位置需要同时加入 `include snippets/shuyoufang-security-headers.conf;`，以便保留安全响应头。

将 `nginx/shuyoufang-static-performance.conf` 安装到 `/etc/nginx/snippets/`，在同一个 HTTPS `server` 内加入 `include snippets/shuyoufang-static-performance.conf;`。浏览器请求 gzip 时，Nginx 会压缩 `/assets/` 下符合条件的 CSS 和 JavaScript。发布后用真实资源请求检查 `Content-Encoding: gzip` 和 `Vary: Accept-Encoding`。

Nginx 按客户端 IP 分别统计以下请求。

| 请求                       |   平均上限 | 可额外突发 |
| -------------------------- | ---------: | ---------: |
| API（预检除外）            |   60 次/秒 |     180 次 |
| 登录和验证码校验等认证操作 |    3 次/秒 |      45 次 |
| 注册和邮件验证码发送       | 30 次/分钟 |      30 次 |

单账号验证码发送间隔仍由服务端校验。使用 CDN 或其他前置代理时，先为 Nginx 配置可信代理的来源网段和真实 IP 解析。Node 的监听端口仅供本机 Nginx 访问。

先执行 `sudo nginx -t`，通过后执行 `sudo systemctl reload nginx`。上线后检查首页、管理页、公告 API 与正常登录。回滚时恢复站点配置中的 include 变更，通过 `nginx -t` 后重新加载。

## systemd

将 `systemd/shuyoufang.conf` 安装为 `/etc/systemd/system/shuyoufang.service.d/20-graceful-stop.conf`。执行 `sudo systemctl daemon-reload` 后重启服务。Nginx 的上游使用 `127.0.0.1` 访问 Node。

systemd 先向 Node 主进程发送 SIGTERM，运行中的子进程可继续完成任务。应用最多等待 30 秒，随后退出，未完成的任务由既有的启动恢复逻辑处理。systemd 的停止超时为 40 秒。
