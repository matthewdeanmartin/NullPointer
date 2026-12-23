module.exports = {
  "/images/**": { target: "http://127.0.0.1:4317", changeOrigin: true },
  "/api/**": {
    target: "http://127.0.0.1:4317",
    changeOrigin: true,
    configure(proxy) {
      proxy.on("proxyReq", (out, req) => {
        if (req.headers.origin === "http://localhost:4200")
          out.setHeader("origin", "http://127.0.0.1:4317");
      });
    },
  },
};
