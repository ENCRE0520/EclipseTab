import { Sticker } from '@/features/shelf/types/sticker';
import { useZenShelf } from '@/features/shelf/context/ZenShelfContext';
import { CalendarWidget } from './CalendarWidget';
import { DateClockWidget } from './DateClockWidget';
import { FlipClockWidget } from './FlipClockWidget';
import { ShakeClockWidget, type ShakeClockHandle } from './ShakeClockWidget';
import { FocusWidget } from './FocusWidget';
import { CountdownWidget } from './CountdownWidget';

export function ProductivityWidget({ sticker, preview = false, scale = sticker.scale || 1, shakeClockRef }: {
    sticker: Sticker; preview?: boolean; scale?: number; shakeClockRef?: React.Ref<ShakeClockHandle>;
}) {
    const { updateSticker } = useZenShelf();
    if (sticker.widgetType === 'dateClock') return <DateClockWidget scale={scale} preview={preview} />;
    if (sticker.widgetType === 'flipClock') return <FlipClockWidget scale={scale} preview={preview} />;
    if (sticker.widgetType === 'shakeClock') return <ShakeClockWidget ref={shakeClockRef} scale={scale} preview={preview} />;
    if (sticker.widgetType === 'calendar') return <CalendarWidget scale={scale} preview={preview} />;
    if (sticker.widgetType === 'focus') return <FocusWidget scale={scale} preview={preview} value={sticker.focus}
        onChange={focus => updateSticker(sticker.id, { focus })} />;
    return <CountdownWidget scale={scale} preview={preview} value={sticker.countdown}
        onChange={countdown => updateSticker(sticker.id, { countdown })} />;
}
