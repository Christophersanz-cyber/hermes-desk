declare module "@novnc/novnc/core/rfb.js" {
  export default class RFB {
    constructor(target: HTMLElement, url: string);
    disconnect(): void;
  }
}
