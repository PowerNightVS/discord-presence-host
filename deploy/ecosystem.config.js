// pm2 config for the gateway worker. From the repo root:
//   npm ci && npm run build:worker
//   pm2 start deploy/ecosystem.config.js && pm2 save && pm2 startup
//
// Note: pm2's max_restarts counts "unstable" restarts (process died within
// min_uptime). A value of 0 makes pm2 stop the app after the first crash
// (`unstable_restarts >= 0` is always true), so we use a very large number.
module.exports = {
  apps: [
    {
      name: "discord-presence-host",
      script: "dist/worker.js",
      cwd: __dirname + "/..",
      node_args: "--env-file=.env",
      instances: 1,
      exec_mode: "fork",
      autorestart: true,
      max_restarts: 1000000,
      min_uptime: "10s",
      restart_delay: 5000,
      exp_backoff_restart_delay: 1000,
      kill_timeout: 10000,
      max_memory_restart: "200M",
      env: { NODE_ENV: "production", PORT: "8080" },
    },
  ],
};
