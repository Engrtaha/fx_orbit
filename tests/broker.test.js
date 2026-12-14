import { describe, expect, it } from 'vitest';
import { PRACTICE_HOST, brokerConfig, orderBody, placeOrder, toInstrument } from '../server/broker.js';

const env = { OANDA_PRACTICE_TOKEN: 'test-token', OANDA_PRACTICE_ACCOUNT: '101-004-1234567-001' };

describe('OANDA practice account', () => {
  it('is off without credentials and never talks to a live server', () => {
    expect(brokerConfig({}).enabled).toBe(false);
    expect(brokerConfig({ ...env, OANDA_PRACTICE_HOST: 'https://api-fxtrade.oanda.com' })).toMatchObject({ enabled: false });
    expect(brokerConfig(env)).toMatchObject({ enabled: true, host: PRACTICE_HOST });
  });

  it('builds a market order with the stop and target attached', () => {
    expect(toInstrument('XAU/USD')).toBe('XAU_USD');
    expect(toInstrument('BTC/USD')).toBeNull();
    expect(toInstrument('US100')).toBeNull();
    expect(orderBody({ symbol: 'EUR/USD', side: 'SELL', units: 1000, sl: 1.1, tp: 1.09 }).order).toMatchObject({
      type: 'MARKET', instrument: 'EUR_USD', units: '-1000', stopLossOnFill: { price: '1.1' }, takeProfitOnFill: { price: '1.09' },
    });
    expect(orderBody({ symbol: 'EUR/USD', side: 'BUY', units: 1, sl: 1.0849123456 }).order.stopLossOnFill.price).toBe('1.08491');
    expect(orderBody({ symbol: 'USD/JPY', side: 'BUY', units: 1, sl: 149.123456 }).order.stopLossOnFill.price).toBe('149.123');
    expect(() => orderBody({ symbol: 'EUR/USD', side: 'BUY', units: 1000 })).toThrow(/stop loss/);
    expect(() => orderBody({ symbol: 'EUR/USD', side: 'BUY', units: 0, sl: 1 })).toThrow(/units/);
  });

  it('sends the order to the practice host with the token and reads the fill', async () => {
    const calls = [];
    const fetchFn = async (url, init) => {
      calls.push({ url, init });
      return { ok: true, json: async () => ({ orderFillTransaction: { id: '7', price: '1.08512', units: '1000', tradeOpened: { tradeID: '8' } } }) };
    };
    const fill = await placeOrder({ symbol: 'EUR/USD', side: 'BUY', units: 1000, sl: 1.08, tp: 1.09 }, { env, fetchFn });
    expect(fill).toEqual({ id: '8', price: 1.08512, units: 1000 });
    expect(calls[0].url).toBe(`${PRACTICE_HOST}/v3/accounts/101-004-1234567-001/orders`);
    expect(calls[0].init.headers.Authorization).toBe('Bearer test-token');
    expect(JSON.parse(calls[0].init.body).order.positionFill).toBe('OPEN_ONLY');
  });

  it('reports a fill that opened no trade as an error, not a mirrored trade', async () => {
    const fetchFn = async () => ({ ok: true, json: async () => ({ orderFillTransaction: { id: '9', price: '1.085', units: '-1000' } }) });
    await expect(placeOrder({ symbol: 'EUR/USD', side: 'SELL', units: 1000, sl: 1.09 }, { env, fetchFn }))
      .rejects.toThrow(/reduced an existing position/);
  });
});
