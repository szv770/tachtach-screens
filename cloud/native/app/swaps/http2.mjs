/** Instead of node:http2: the AI connector's web adapter only asks "is this an HTTP/2 request?". It never is. */
export class Http2ServerRequest {}
export class Http2ServerResponse {}
export const constants = { NGHTTP2_NO_ERROR: 0, NGHTTP2_CANCEL: 8 };
