import { CATEGORY_KEY } from '@/lib/categoryKeys';
import { useState } from 'react';
import { useRouter } from 'expo-router';
import { goBack } from '@/navigation/goBack';
import { View, ScrollView } from 'react-native';
import { ScreenHeader } from '@/components/ScreenHeader';
import { Txt } from '@/components/primitives/Txt';
import { Button } from '@/components/Button';
import { SectionHeader } from '@/components/SectionHeader';
import { SliderField } from '@/components/SliderField';
import { Switch } from '@/components/Switch';
import { WhatIfResult } from '@/components/WhatIfResult';
import { useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { useSaveWhatIf, useWhatIf, type WhatIfOverrides } from '@/hooks/useWhatIf';
import { t } from '@/i18n';
import { formatCents } from '@/lib/money';
import { useActionToast } from '@/hooks/useActionToast';

// prototype/parts/3-scan-plan.html:203-220 Screen/PlanWhatIf. Sliders/toggles hold local overrides;
// useWhatIf(overrides) recomputes the result live, same as the prototype's own oninput="whatIf()".
export function PlanWhatIf() {
  const router = useRouter();
  const lang = useSession((s) => s.lang);
  const { color, space } = useTheme();
  // Outside demo these actions store nothing yet: the toast says so instead of claiming a result.
  const showToast = useActionToast();
  const [overrides, setOverrides] = useState<WhatIfOverrides>({});
  const { data: model } = useWhatIf(overrides);
  const save = useSaveWhatIf();
  const demo = useSession((s) => s.demo);
  const plainToast = useOverlay((s) => s.showToast);

  if (!model) return null;

  const setSlider = (key: (typeof CATEGORY_KEY)['eatingOut'] | (typeof CATEGORY_KEY)['clothing'] | (typeof CATEGORY_KEY)['delivery'] | 'save', cents: number) => {
    const field = { uiteten: 'uitetenCents', kleding: 'kledingCents', bezorgd: 'bezorgdCents', save: 'saveCents' } as const;
    setOverrides((o) => ({ ...o, [field[key]]: cents }));
  };

  return (
    <View testID="screen-plan-whatif" style={{ flex: 1, backgroundColor: color.paper }}>
      <ScreenHeader back={{ label: t('budgets', lang), onPress: () => goBack(router, '/plan/budgets') }} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: space.screen, paddingBottom: 24 }}>
        <Txt style="title" textStyle={{ marginTop: 4 }}>{t('what-if', lang)}</Txt>

        <WhatIfResult periodCents={model.result.periodCents} dayCents={model.result.dayCents} saveCents={model.result.saveCents} />

        <SectionHeader title={t('variable', lang)} />
        {model.sliders.filter((s) => s.key !== 'save').map((s, i) => (
          <SliderField
            key={s.key}
            label={s.label}
            valueLabel={formatCents(s.valueCents, { lang, whole: true })}
            value={s.valueCents}
            min={s.min}
            max={s.max}
            step={s.step}
            // The first slider sits right after a SectionHeader — see SliderField's own comment on why
            // that one gets a reduced marginTop (CSS margin-collapse RN doesn't do).
            marginTop={i === 0 ? 6 : undefined}
            onChange={(v) => setSlider(s.key as (typeof CATEGORY_KEY)['eatingOut'] | (typeof CATEGORY_KEY)['clothing'] | (typeof CATEGORY_KEY)['delivery'], v)}
          />
        ))}

        <SectionHeader title={t('fixed-costs', lang)} />
        {model.toggles.map((tg) => (
          <Switch
            key={tg.key}
            label={tg.label}
            sub={tg.sub}
            value={tg.off}
            onChange={(v) => setOverrides((o) => ({ ...o, [tg.key === 'gym' ? 'gymOff' : 'netflixOff']: v }))}
          />
        ))}

        <SectionHeader title={t('savings', lang)} />
        {model.sliders.filter((s) => s.key === 'save').map((s) => (
          <SliderField
            key={s.key}
            label={s.label}
            valueLabel={formatCents(s.valueCents, { lang, whole: true })}
            value={s.valueCents}
            min={s.min}
            max={s.max}
            step={s.step}
            marginTop={6}
            onChange={(v) => setSlider('save', v)}
          />
        ))}

        <Button
          label={t('make-this-my-plan', lang)}
          variant="primary"
          style={{ marginTop: 24 }}
          onPress={async () => {
            // Phase 8: outside demo the sliders' limits and the savings become the plan first.
            if (!demo) {
              if (save.isPending) return;
              const v = (key: string) => model.sliders.find((s) => s.key === key)?.valueCents ?? 0;
              await save.mutateAsync({ uitetenCents: v(CATEGORY_KEY.eatingOut), kledingCents: v(CATEGORY_KEY.clothing), bezorgdCents: v(CATEGORY_KEY.delivery), saveCents: v('save') });
              router.push('/plan/budgets');
              return plainToast(t('plan-saved', lang));
            }
            router.push('/plan/budgets');
            showToast(t('plan-saved', lang));
          }}
        />
      </ScrollView>
    </View>
  );
}
