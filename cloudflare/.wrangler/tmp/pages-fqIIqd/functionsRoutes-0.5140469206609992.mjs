import { onRequest as __api___route___js_onRequest } from "/home/shnl/Projects/Resume_projects/Event-driven-order-management-microservices/cloudflare/functions/api/[[route]].js"

export const routes = [
    {
      routePath: "/api/:route*",
      mountPath: "/api",
      method: "",
      middlewares: [],
      modules: [__api___route___js_onRequest],
    },
  ]