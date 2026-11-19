import Image from "next/image";

export function MilanWordmark({ className }: { className?: string }) {
  return (
    <Image
      src="/milan-wordmark.svg"
      alt="Milan"
      width={228}
      height={72}
      className={className}
    />
  );
}
