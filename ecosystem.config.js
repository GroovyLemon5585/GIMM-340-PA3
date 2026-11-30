module.exports = {
  apps: [{
    name: "sensor-app",
    script: "./index.js",
    interpreter: "node",
    env: {
      NODE_ENV: "production"
    },
    exec_mode: "fork",
    args: ""
  }]
};
