import React from 'react';
import { Sticker } from '@/features/shelf/types/sticker';
import { useZenShelfActions } from '@/features/shelf/context/ZenShelfContext';
import { CalendarWidget } from './CalendarWidget';
import { DateClockWidget } from './DateClockWidget';
import { FlipClockWidget } from './FlipClockWidget';
import { ShakeClockWidget, type ShakeClockHandle } from './ShakeClockWidget';
import { PosterClockWidget } from './PosterClockWidget';
import { NumeralClockWidget } from './NumeralClockWidget';
import { FocusWidget } from './FocusWidget';
import { CountdownWidget } from './CountdownWidget';
import { CoinWidget } from './CoinWidget';
import { DiceWidget } from './DiceWidget';

export const ProductivityWidget = React.memo(function ProductivityWidget({ sticker, preview = false, scale = sticker.scale || 1, shakeClockRef }: {
    sticker: Sticker; preview?: boolean; scale?: number; shakeClockRef?: React.Ref<ShakeClockHandle>;
}) {
    const { updateSticker } = useZenShelfActions();
    if (sticker.widgetType === 'dateClock') return <DateClockWidget scale={scale} preview={preview} />;
    if (sticker.widgetType === 'flipClock') return <FlipClockWidget scale={scale} preview={preview} />;
    if (sticker.widgetType === 'shakeClock') return <ShakeClockWidget ref={shakeClockRef} scale={scale} preview={preview} />;
    if (sticker.widgetType === 'posterClock') return <PosterClockWidget scale={scale} preview={preview} />;
    if (sticker.widgetType === 'numeralClock') return <NumeralClockWidget scale={scale} preview={preview} />;
    if (sticker.widgetType === 'calendar') return <CalendarWidget scale={scale} preview={preview} />;
    if (sticker.widgetType === 'coin') return <CoinWidget scale={scale} preview={preview} value={sticker.coin}
        onChange={coin => updateSticker(sticker.id, { coin })} />;
    if (sticker.widgetType === 'dice') return <DiceWidget scale={scale} preview={preview} value={sticker.dice}
        onChange={dice => updateSticker(sticker.id, { dice })} />;
    if (sticker.widgetType === 'focus') return <FocusWidget scale={scale} preview={preview} value={sticker.focus}
        onChange={focus => updateSticker(sticker.id, { focus })} />;
    return <CountdownWidget scale={scale} preview={preview} value={sticker.countdown}
        onChange={countdown => updateSticker(sticker.id, { countdown })} />;
});
