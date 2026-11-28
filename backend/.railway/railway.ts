import { defineRailway, project, service } from "railway/iac";

export default defineRailway(() => {
  const cashRegisterClose = service("cash-register-close", {
    build: { buildEnvironment: "V3", builder: "RAILPACK" },
    deploy: {
      cronSchedule: "0 3 * * *",
      restartPolicyType: "NEVER",
      startCommand: "npm start",
    },
    replicas: { "iad": 1 },
  });
  const backend = service("backend", {
    build: { buildEnvironment: "V3", builder: "RAILPACK" },
    replicas: { "iad": 1 },
  });

  return project("pos-milan-prod", {
    variables: { managed: false },
    resources: [cashRegisterClose, backend],
  });
});
