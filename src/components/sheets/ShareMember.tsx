import { useState } from 'react';
import { View } from 'react-native';
import { Txt } from '../primitives/Txt';
import { Press } from '../primitives/Pressable';
import { TextField, FieldShell } from '../primitives/Field';
import { Button } from '../Button';
import { useSheetSticky } from '../Sheet';
import { MEMBER_HUES, MemberAvatar } from '../MemberAvatar';
import { categoryColor, tint, useTheme } from '@/lib/theme';
import { useSession } from '@/state/session';
import { useOverlay } from '@/state/overlay';
import { useSharing } from '@/hooks/useSharing';
import { lastFileText, lastSeenText, memberRemoved, removeMemberAsk } from '@/i18n/compose';
import { log } from '@/lib/log';
import { UNNAMED } from '@/sharing/members';
import { t, tr } from '@/i18n';

// prototype/parts/5c-shopping-sharing-sheets.html Sheet/ShareMember: one member's name and colour, and Remove from household
// (a new key is made for the others). Bare, the prototype's Sara; `seen` is the English fragment of "last seen …", `file` the day and time of "last file …" (the share file carries no presence).
export function ShareMember({ memberId = '', name: current = 'Sara', hue: currentHue = 'vers', me = false, seen = '2 min ago', file }: { memberId?: string; name?: string; hue?: string; me?: boolean; seen?: string | null; file?: { day: string | null; time: string } } = {}) {
  const lang = useSession((s) => s.lang);
  const demo = useSession((s) => s.demo);
  const { color } = useTheme();
  const { closeSheet, openDialog, closeDialog, showToast } = useOverlay();
  const { editMember, remove } = useSharing();
  const [name, setName] = useState(me && current === UNNAMED ? '' : current); // the stored default is a placeholder, so a typed name is not appended to it
  const [hue, setHue] = useState(currentHue);
  const ready = name.trim().length > 0;

  async function onSave() {
    try {
      if (!demo) await editMember.mutateAsync({ id: memberId, name, color: hue, me });
      closeSheet();
      showToast(t('saved', lang));
    } catch (e) {
      log.warn('share: member save failed', { error: e instanceof Error ? e.name : 'error' });
      showToast(t('couldn-t-save-try-again', lang));
    }
  }

  function askRemove() {
    closeSheet();
    openDialog('share-remove', {
      title: removeMemberAsk(current, lang),
      body: tr(demo ? 'She keeps what she already has and gets nothing new. A new key is made for everyone else.' : 'They keep what they already have and get nothing new. A new key is made for everyone else.', lang), // a real member's gender is not known
      actions: [
        { label: t('cancel', lang), variant: 'secondary', autofocus: true, onPress: closeDialog },
        {
          label: t('remove', lang), variant: 'danger',
          onPress: async () => {
            closeDialog();
            try {
              if (!demo) await remove.mutateAsync(memberId);
              showToast(memberRemoved(current, lang));
            } catch (e) {
              log.warn('share: remove failed', { error: e instanceof Error ? e.name : 'error' });
              showToast(t('couldn-t-save-try-again', lang));
            }
          },
        },
      ],
    });
  }

  useSheetSticky(<Button label={t('save', lang)} variant="primary" disabled={!ready} onPress={() => { void onSave(); }} />);

  return (
    <>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <MemberAvatar name={name || current} hue={hue} tile />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Txt style="title" numberOfLines={1}>{current}</Txt>
          <Txt style="meta" color={color['ink-2']}>{me ? t('this-phone', lang) : file ? lastFileText(file.day, file.time, lang) : lastSeenText(seen, lang)}</Txt>
        </View>
      </View>
      <TextField label={t('name', lang)} placeholder={tr('Your name here', lang)} value={name} onChangeText={(v) => setName(v.slice(0, 40))} />
      <FieldShell label={t('colour', lang)}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {MEMBER_HUES.map((h) => <Swatch key={h} hue={h} label={tr(HUE_NAMES[h], lang)} pressed={h === hue} onPress={() => setHue(h)} />)}
        </View>
      </FieldShell>
      {!me && (
        <>
          <Button label={t('remove-from-household', lang)} variant="text" color={color.over} padding={0} style={{ marginTop: 20 }} onPress={askRemove} />
          <Txt style="meta" color={color['ink-2']} textStyle={{ marginTop: 8, marginHorizontal: 4 }}>{demo ? t('a-new-key-is-made-for-the-others-she-keeps-what-', lang) : tr('A new key is made for the others. They keep what they already have and get nothing new.', lang)}</Txt>
        </>
      )}
    </>
  );
}

// `.chip.filter` holding one `.sdot` (1-head.html:396-398, 442): a 36 px pill with the hue's 18 px dot, brand-ringed when picked.
// The palette is all blues, so a colour is named by its shade (the slug is a category name and means nothing to the owner).
const HUE_NAMES: Record<(typeof MEMBER_HUES)[number], string> = { vers: 'Teal', brand: 'Blue', koffie: 'Indigo', abonnementen: 'Deep indigo', kleding: 'Sky blue' };

function Swatch({ hue, label, pressed, onPress }: { hue: string; label: string; pressed: boolean; onPress: () => void }) {
  const { color } = useTheme();
  const c = hue === 'brand' ? color.brand : categoryColor(hue);
  return (
    <Press onPress={onPress} accessibilityRole="radio" accessibilityState={{ selected: pressed }} accessibilityLabel={label} hitSlop={6}>
      <View style={{ height: 36, paddingHorizontal: 14, borderRadius: 18, borderWidth: 1, justifyContent: 'center', backgroundColor: pressed ? color['brand-soft'] : color.sheet, borderColor: pressed ? color.brand : color.rule }}>
        <View style={{ width: 18, height: 18, borderRadius: 6, backgroundColor: tint(c, 0.16) }} />
      </View>
    </Press>
  );
}
