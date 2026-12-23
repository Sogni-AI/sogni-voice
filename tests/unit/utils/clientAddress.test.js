import { describe, expect, it } from 'vitest';
import { clientAddress } from '../../../src/utils/clientAddress.js';

const request = (headers = {}, remoteAddress = '198.51.100.7') => ({ headers, info: { remoteAddress } });

describe('clientAddress', () => {
  it('uses the connection unless a header is configured', () => {
    const forged = request({ 'x-client-ip': '192.0.2.1' });
    expect(clientAddress(forged, null)).toBe('198.51.100.7');
    expect(clientAddress(forged, 'x-client-ip')).toBe('192.0.2.1');
  });

  it.each([
    ['missing', undefined],
    ['empty', ''],
    ['a list', '192.0.2.1, 192.0.2.2'],
    ['not an address', 'somebody'],
  ])('uses the connection when the header is %s', (_name, value) => {
    expect(clientAddress(request({ 'x-client-ip': value }), 'x-client-ip')).toBe('198.51.100.7');
  });

  it('treats an IPv4-mapped address as IPv4', () => {
    expect(clientAddress(request({ 'x-client-ip': '::ffff:192.0.2.1' }), 'x-client-ip')).toBe('192.0.2.1');
  });

  it.each([
    ['2001:db8:1:2::1', '2001:db8:1:2:ffff:ffff:ffff:ffff'],
    ['2001:db8:1:2:3:4:5:6', '2001:0DB8:0001:0002::'],
    ['2001:db8::1', '2001:db8:0:0:9::'],
    ['::1', '::2'],
    ['64:ff9b::192.0.2.1', '64:ff9b::192.0.2.2'],
  ])('counts %s and %s as one IPv6 network', (first, second) => {
    expect(clientAddress(request({}, first))).toBe(clientAddress(request({}, second)));
  });

  it('keeps separate IPv6 networks apart', () => {
    expect(clientAddress(request({}, '2001:db8:1:2::1')))
      .not.toBe(clientAddress(request({}, '2001:db8:1:3::1')));
  });

  it('still answers once the client has disconnected', () => {
    expect(clientAddress({ headers: {}, info: {} })).toBe('');
  });
});
