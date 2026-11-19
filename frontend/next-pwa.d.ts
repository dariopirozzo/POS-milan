declare module "next-pwa" {
  type PWAOptions = {
    dest: string;
    disable?: boolean;
    register?: boolean;
    skipWaiting?: boolean;
  };

  function withPWAInit(options: PWAOptions): <T>(config: T) => T;

  export default withPWAInit;
}
