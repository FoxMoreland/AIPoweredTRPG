import { Label } from '../../components/ui/primitives';
import {
  narrativeCombinationDescription,
  narrativeLengthRange,
  type NarrativeControls,
} from './narrative-controls';

/** 发报用的叙事控制：自由度/细节度滑杆、组合效果说明与预计正文长度。 */
export function TelexControls({
  controls,
  onChange,
}: {
  controls: NarrativeControls;
  onChange: (patch: Partial<NarrativeControls>) => void;
}) {
  const length = narrativeLengthRange('action', controls.freedom, controls.detail);
  return (
    <section className="panel space-y-4 p-4" aria-label="发报叙事控制">
      {[
        {
          id: 'telex-freedom',
          label: '叙事自由度',
          value: controls.freedom,
          patch: 'freedom' as const,
        },
        {
          id: 'telex-detail',
          label: '叙事细节度',
          value: controls.detail,
          patch: 'detail' as const,
        },
      ].map((control) => (
        <div key={control.id} className="space-y-1.5">
          <div className="flex items-center justify-between">
            <Label htmlFor={control.id}>{control.label}</Label>
            <output htmlFor={control.id} className="font-serif-cn text-sm text-gold">
              {control.value}
            </output>
          </div>
          <input
            id={control.id}
            type="range"
            min="0"
            max="100"
            step="5"
            value={control.value}
            onChange={(event) => {
              const value = Number(event.target.value);
              onChange(control.patch === 'freedom' ? { freedom: value } : { detail: value });
            }}
            className="w-full accent-gold"
          />
        </div>
      ))}
      <div
        className="space-y-1.5 rounded-lg border border-line bg-panel-strong/40 p-3"
        aria-live="polite"
      >
        <strong className="text-xs font-semibold tracking-wide text-gold">组合效果</strong>
        <span className="block text-xs leading-relaxed text-ink">
          {narrativeCombinationDescription('action', controls.freedom, controls.detail)}
        </span>
        <small className="block text-[11px] leading-relaxed text-dim">
          预计发报行动正文约 {length.min}～{length.max}{' '}
          字；实际长度受模型上限与场景内容影响，电报消息本身不受影响。
        </small>
      </div>
    </section>
  );
}
