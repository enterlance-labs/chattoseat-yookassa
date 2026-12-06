import { index, route, type RouteConfig } from "@react-router/dev/routes";
export default [
  index("routes/home.tsx"),
  route("admin/:section?", "routes/admin.tsx"),
  route("resources/finance", "routes/finance-resource.tsx"),
] satisfies RouteConfig;
