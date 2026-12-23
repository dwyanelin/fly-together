import { describe, expect, it } from 'vitest';
import { buildCarouselMessage, buildFlexBubble } from '../../src/services/flex-builder.js';

interface FlexBubbleShape {
  type: string;
  header: { backgroundColor: string; contents: unknown[] };
  body: { contents: unknown[] };
  footer: { contents: unknown[] };
}

interface FlexMessageShape {
  type: string;
  altText: string;
  contents: { type: string; contents?: unknown[] };
}

const sampleInput = {
  targetName: '東京(成田)',
  outboundDate: '2026-10-24',
  returnDate: '2026-11-01',
  currency: 'TWD',
  flights: [
    { airline: 'China Airlines', outboundTime: '2026-10-24 08:30', price: 11000 },
    { airline: 'EVA Air', outboundTime: '2026-10-24 14:00', price: 12500 }
  ],
  bookingLink: 'https://www.google.com/travel/flights/search?tfs=abc'
};

describe('buildFlexBubble', () => {
  it('returns a bubble object with correct type', () => {
    const bubble = buildFlexBubble(sampleInput) as FlexBubbleShape;
    expect(bubble.type).toBe('bubble');
  });

  it('contains header with target name', () => {
    const bubble = buildFlexBubble(sampleInput) as FlexBubbleShape;
    const headerTexts = JSON.stringify(bubble.header);
    expect(headerTexts).toContain('東京(成田)');
  });

  it('contains formatted dates in header', () => {
    const bubble = buildFlexBubble(sampleInput) as FlexBubbleShape;
    const headerTexts = JSON.stringify(bubble.header);
    expect(headerTexts).toContain('10/24');
    expect(headerTexts).toContain('11/01');
  });

  it('contains flight rows in body', () => {
    const bubble = buildFlexBubble(sampleInput) as FlexBubbleShape;
    const bodyText = JSON.stringify(bubble.body);
    expect(bodyText).toContain('China Airlines');
    expect(bodyText).toContain('EVA Air');
    expect(bodyText).toContain('$11,000');
    expect(bodyText).toContain('$12,500');
  });

  it('contains booking button in footer', () => {
    const bubble = buildFlexBubble(sampleInput) as FlexBubbleShape;
    const footerText = JSON.stringify(bubble.footer);
    expect(footerText).toContain('查看航班');
    expect(footerText).toContain(sampleInput.bookingLink);
  });

  it('handles Unknown outbound time', () => {
    const input = {
      ...sampleInput,
      flights: [{ airline: 'Test', outboundTime: 'Unknown', price: 10000 }]
    };
    const bubble = buildFlexBubble(input) as FlexBubbleShape;
    const bodyText = JSON.stringify(bubble.body);
    expect(bodyText).toContain('未知');
  });

  it('uses Tiffany Blue palette and displays route code, savings badge, trip days, and settings link', () => {
    const bubble = buildFlexBubble({
      ...sampleInput,
      departureId: 'TPE',
      arrivalId: 'NRT',
      maxPrice: 13000,
      settingsUrl: 'https://dwyanelin.github.io/fly-together/'
    }) as FlexBubbleShape;

    const fullText = JSON.stringify(bubble);
    expect(bubble.header.backgroundColor).toBe('#0ABAB5');
    expect(fullText).toContain('TPE → NRT');
    expect(fullText).toContain('低於門檻 $2,000');
    expect(fullText).toContain('8 天');
    expect(fullText).toContain('調整追蹤設定');
    expect(fullText).toContain('https://dwyanelin.github.io/fly-together/');
    expect(fullText).not.toContain('#1DB446');
  });

  it('displays 當天來回 when outboundDate equals returnDate', () => {
    const bubble = buildFlexBubble({
      ...sampleInput,
      outboundDate: '2027-02-06',
      returnDate: '2027-02-06'
    }) as FlexBubbleShape;
    expect(JSON.stringify(bubble.header)).toContain('當天來回');
  });

  it('truncates displayed flight rows to 5 and shows overflow count notice', () => {
    const sevenFlights = [
      { airline: 'STARLUX', outboundTime: '2026-10-24 18:00', price: 12900 },
      { airline: 'China Airlines', outboundTime: '2026-10-24 08:30', price: 10800 },
      { airline: 'EVA Air', outboundTime: '2026-10-24 09:00', price: 11200 },
      { airline: 'Japan Airlines', outboundTime: '2026-10-24 10:00', price: 11500 },
      { airline: 'ANA', outboundTime: '2026-10-24 13:30', price: 11900 },
      { airline: 'China Airlines', outboundTime: '2026-10-24 15:00', price: 12200 },
      { airline: 'EVA Air', outboundTime: '2026-10-24 16:45', price: 12600 }
    ];

    const bubble = buildFlexBubble({
      ...sampleInput,
      maxPrice: 10800,
      flights: sevenFlights
    }) as FlexBubbleShape;

    const fullText = JSON.stringify(bubble);
    expect(fullText).toContain('達標通知');
    expect(fullText).toContain('另有 2 個達標班次，點擊下方查看完整列表');
    expect(fullText).toContain('$10,800');
    expect(fullText).not.toContain('$12,600');
    expect(fullText).not.toContain('$12,900');
  });

  it('handles empty flights array and invalid date range gracefully', () => {
    const bubble = buildFlexBubble({
      ...sampleInput,
      outboundDate: '2026-11-05',
      returnDate: '2026-11-01',
      flights: []
    }) as FlexBubbleShape;

    const headerText = JSON.stringify(bubble.header);
    const bodyText = JSON.stringify(bubble.body);
    expect(headerText).toContain('11/05（出發）→ 11/01（回程）');
    expect(headerText).not.toContain('天');
    expect(bodyText).not.toContain('最低來回含稅');
  });
});

describe('buildCarouselMessage', () => {
  it('wraps single bubble without carousel', () => {
    const bubble = buildFlexBubble(sampleInput);
    const msg = buildCarouselMessage([bubble]) as FlexMessageShape;
    expect(msg.type).toBe('flex');
    expect(msg.contents.type).toBe('bubble');
  });

  it('wraps multiple bubbles in a carousel', () => {
    const bubble1 = buildFlexBubble(sampleInput);
    const bubble2 = buildFlexBubble({ ...sampleInput, targetName: '福岡' });
    const msg = buildCarouselMessage([bubble1, bubble2]) as FlexMessageShape;
    expect(msg.type).toBe('flex');
    expect(msg.contents.type).toBe('carousel');
    expect(msg.contents.contents?.length).toBe(2);
  });

  it('includes altText', () => {
    const bubble = buildFlexBubble(sampleInput);
    const msg = buildCarouselMessage([bubble]) as FlexMessageShape;
    expect(msg.altText).toContain('達標機票');
  });
});
