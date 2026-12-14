FROM nginx:1.27-alpine

COPY --chown=node:node nginx.conf /etc/nginx/conf.d/default.conf
COPY --chown=node:node index.html /usr/share/nginx/html/index.html
COPY --chown=node:node css /usr/share/nginx/html/css
COPY --chown=node:node js /usr/share/nginx/html/js
COPY --chown=node:node assets /usr/share/nginx/html/assets
COPY --chown=node:node vendor /usr/share/nginx/html/vendor

EXPOSE 80
HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 CMD wget -qO- http://127.0.0.1/ >/dev/null || exit 1
