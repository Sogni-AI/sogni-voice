import { isIP, isIPv6 } from 'node:net';

// A single customer usually holds a whole IPv6 /64, so count it as one client.
const ipv6Network = (address) => {
  const [head, tail] = address.split('::');
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const zeros = tail === undefined ? 0 : 8 - left.length - right.length;
  return [...left, ...Array(zeros).fill('0'), ...right]
    .slice(0, 4)
    .map((group) => parseInt(group, 16).toString(16))
    .join(':');
};

/**
 * The address a request is counted under. `header` names the request header in
 * which the reverse proxy puts the visitor's address. Without one, or when it does
 * not hold exactly one address, this is the address that opened the connection.
 */
export const clientAddress = (request, header) => {
  const forwarded = header ? request.headers[header] : null;
  // Node drops the connection address once the client has disconnected.
  const connection = request.info.remoteAddress ?? '';
  const address = (isIP(forwarded ?? '') ? forwarded : connection)
    .replace(/^::ffff:(?=\d+\.)/i, '');
  return isIPv6(address) ? ipv6Network(address) : address;
};
