declare module "qrcode" {
  export function toDataURL(value: string, options?: object): Promise<string>;
}
