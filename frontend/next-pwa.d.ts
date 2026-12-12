declare module "next-pwa" {
  type PWAOptions = {
    dest: string;
    runtimeCaching?: object[];
    disable?: boolean;
    register?: boolean;
    skipWaiting?: boolean;
  };

  function withPWAInit(options: PWAOptions): <T>(config: T) => T;

  export default withPWAInit;
}

declare module "next-pwa/cache" {
  const rules: object[];
  export default rules;
}
