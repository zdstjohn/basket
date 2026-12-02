import { describe, expect, it } from 'vitest';
import { chainDisplayName, connectedDetail, krogerStore } from '@/lib/kroger/banner';

const FM = ['FRED'] as const;

describe('krogerStore', () => {
  it('names Fred Meyer and sends its cart', () => {
    expect(krogerStore('Fred Meyer - Tacoma-Sprague', FM)).toEqual({
      chain: 'FRED', name: 'Fred Meyer', place: 'Tacoma-Sprague', canSendCart: true, cartUrl: 'https://www.fredmeyer.com/cart',
    });
  });
  it('names QFC and sends only when the server allows it', () => {
    expect(krogerStore('QFC - Tacoma Proctor', FM)).toEqual({
      chain: 'QFC', name: 'QFC', place: 'Tacoma Proctor', canSendCart: false, cartUrl: null,
    });
    expect(krogerStore('QFC - Tacoma Proctor', ['FRED', 'QFC'])).toMatchObject({
      canSendCart: true, cartUrl: 'https://www.qfc.com/cart',
    });
  });
  it('matches a known prefix first, case-insensitively', () => {
    expect(krogerStore('fred meyer-Stevens', FM)).toMatchObject({ chain: 'FRED', place: 'Stevens' });
    expect(krogerStore('Fred Meyer', FM)).toMatchObject({ chain: 'FRED', place: null });
  });
  it('splits other stores on the first " - "', () => {
    expect(krogerStore('Pick-n-Save - Milwaukee', FM)).toMatchObject({
      chain: 'OTHER', name: 'Pick-n-Save', place: 'Milwaukee', canSendCart: false, cartUrl: null,
    });
    expect(krogerStore('Odd Store Name', FM)).toMatchObject({
      chain: 'OTHER', name: 'Odd Store Name', canSendCart: false,
    });
  });
  it('defaults to Fred Meyer with no name', () => {
    expect(krogerStore(null, FM)).toMatchObject({ chain: 'FRED', name: 'Fred Meyer', place: null });
    expect(krogerStore(undefined, FM)).toMatchObject({ chain: 'FRED', name: 'Fred Meyer' });
  });
});

describe('chainDisplayName', () => {
  it('maps known chains and nothing else', () => {
    expect(chainDisplayName('FRED')).toBe('Fred Meyer');
    expect(chainDisplayName('QFC')).toBe('QFC');
    expect(chainDisplayName('KROGER')).toBe('Kroger');
    expect(chainDisplayName('RALPHS')).toBe('Ralphs');
    expect(chainDisplayName('KINGSOOPERS')).toBe('King Soopers');
    expect(chainDisplayName('SMITHS')).toBe('Smith’s');
    expect(chainDisplayName('FRYS')).toBe('Fry’s');
    expect(chainDisplayName('NOPE')).toBeNull();
  });
});

describe('connectedDetail', () => {
  it('a connected store that cannot send says so, by its display name', () => {
    expect(connectedDetail(krogerStore('QFC - Tacoma', ['FRED']))).toBe('Connected. Basket can’t send to a QFC cart yet.');
    expect(connectedDetail(krogerStore('Ralphs - Pasadena', ['FRED']))).toBe('Connected. Basket can’t send to a Ralphs cart yet.');
  });
  it('a connected store that can send just says Connected', () => {
    expect(connectedDetail(krogerStore('Fred Meyer - Tacoma', ['FRED']))).toBe('Connected');
    expect(connectedDetail(krogerStore('QFC - Tacoma', ['FRED', 'QFC']))).toBe('Connected');
  });
});
