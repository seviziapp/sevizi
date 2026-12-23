import React, { useEffect, useState, useRef } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TextInput, Pressable, KeyboardAvoidingView, ActivityIndicator, Linking,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ArrowLeft, MapPin, Send, ShieldAlert } from 'lucide-react-native';
import { colors, text, radii, spacing } from '../theme/tokens';
import { useLayout } from '../theme/responsive';
import { fetchMessages, sendMessage, resolveActiveThread } from '../lib/api';
import { getCurrentPosition } from '../lib/geolocation';
import { containsContactInfo } from '../lib/contentSafety';
import { reportError } from '../lib/reportError';

import { tr, locale } from '../i18n';
type Bubble = { id: string; me: boolean; text: string; time: string };

// A shared position is an ordinary message holding a map link, so it reaches the
// other person on every version of the app. Four decimals is about 10 metres,
// and short enough not to be taken for a phone number and removed.
const POSITION = /https:\/\/www\.google\.com\/maps\?q=(-?\d+\.\d+),(-?\d+\.\d+)/;

// One conversation, for clients and providers alike: full screen on phones,
// beside the list of conversations on wider screens (no onBack there).
export function ThreadView({ onBack, ...params }: { requestId?: string; otherName?: string; onBack?: () => void }) {
  const layout = useLayout('read');
  const inset = onBack ? layout.inset : null;
  const [requestId, setRequestId] = useState<string | undefined>(params.requestId);
  const [otherName, setOtherName] = useState<string>(params.otherName ?? 'Sèvizi');
  const [msgs, setMsgs] = useState<Bubble[]>([]);
  const [draft, setDraft] = useState('');
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [locating, setLocating] = useState(false);
  const [warning, setWarning] = useState('');
  const scrollRef = useRef<ScrollView>(null);

  function toBubbles(data: { id: string; fromMe: boolean; text: string; createdAt: string }[]): Bubble[] {
    return data.map(m => ({
      id: m.id, me: m.fromMe, text: m.text,
      time: new Date(m.createdAt).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' }),
    }));
  }

  useEffect(() => {
    let cancelled = false;
    (async () => {
      // If we weren't given a request id, fall back to the active mission thread.
      let rid = params.requestId;
      if (!rid) {
        const active = await resolveActiveThread().catch(() => null);
        if (active) { rid = active.requestId; if (!params.otherName) setOtherName(active.otherName); }
      }
      if (cancelled) return;
      setRequestId(rid);
      if (rid) {
        try { setMsgs(toBubbles(await fetchMessages(rid))); } catch {}
      }
      setLoading(false);
    })();
    return () => { cancelled = true; };
  }, [params.requestId]);

  // poll for new incoming messages
  useEffect(() => {
    if (!requestId) return;
    const t = setInterval(() => { fetchMessages(requestId).then(d => setMsgs(toBubbles(d))).catch(reportError); }, 8000);
    return () => clearInterval(t);
  }, [requestId]);

  async function post(body: string) {
    if (!requestId) return false;
    setSending(true);
    const tempId = String(Date.now());
    const now = new Date().toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' });
    setMsgs(prev => [...prev, { id: tempId, me: true, text: body, time: now }]);
    setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 100);
    try {
      await sendMessage(requestId, body);
      setMsgs(toBubbles(await fetchMessages(requestId)));
      return true;
    } catch {
      setMsgs(prev => prev.filter(m => m.id !== tempId));
      setWarning(tr("Le message n'est pas parti. Vérifiez votre connexion et réessayez."));
      return false;
    } finally {
      setSending(false);
    }
  }

  async function send() {
    if (!draft.trim() || !requestId || sending) return;
    const body = draft.trim();

    // Keep contact info off the platform — see contentSafety.ts for why.
    if (containsContactInfo(body)) {
      setWarning(tr("Merci de ne pas partager de numéro de téléphone ou d'email. Toute la communication doit rester sur Sèvizi."));
      return;
    }
    setWarning('');
    setDraft('');
    if (!await post(body)) setDraft(body);
  }

  async function shareLocation() {
    if (!requestId || sending || locating) return;
    setWarning('');
    setLocating(true);
    const point = await getCurrentPosition();
    setLocating(false);
    if (!point) {
      setWarning(tr('Position introuvable. Autorisez la localisation pour la partager.'));
      return;
    }
    await post(`${tr('Ma position')} : https://www.google.com/maps?q=${point.lat.toFixed(4)},${point.lng.toFixed(4)}`);
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <View style={[styles.header, inset]}>
        {onBack && (
          <Pressable accessibilityRole="button" accessibilityLabel={tr('Retour')} onPress={onBack} style={styles.back}>
            <ArrowLeft size={22} color={colors.encre} />
          </Pressable>
        )}
        <View style={styles.avatar}><Text style={[text.bodyMd, { color: colors.vertDark }]}>{otherName[0]?.toUpperCase()}</Text></View>
        <Text style={[text.h3, { color: colors.encre, flex: 1 }]} numberOfLines={1}>{otherName}</Text>
      </View>

      {/* Persistent reminder: stay on-platform */}
      <View style={[styles.safetyBanner, inset]}>
        <ShieldAlert size={14} color={colors.vertDark} />
        <Text style={[text.caption, { color: colors.vertDark, flex: 1 }]}>
          {tr('Gardez toute communication et tout paiement sur Sèvizi. Ne partagez pas vos coordonnées personnelles.')}</Text>
      </View>

      <ScrollView
        ref={scrollRef}
        contentContainerStyle={[styles.scroll, inset]}
        showsVerticalScrollIndicator={false}
        onContentSizeChange={() => scrollRef.current?.scrollToEnd({ animated: false })}
      >
        {loading ? (
          <ActivityIndicator color={colors.vert} style={{ marginTop: 40 }} />
        ) : !requestId ? (
          <View style={styles.empty}>
            <Text style={[text.small, { color: colors.textMuted, textAlign: 'center' }]}>
              {tr("La messagerie s'ouvre une fois une mission en cours.")}{'\n'}{tr("Acceptez une offre pour discuter avec l'autre partie.")}</Text>
          </View>
        ) : msgs.length === 0 ? (
          <View style={styles.empty}>
            <Text style={[text.small, { color: colors.textMuted, textAlign: 'center' }]}>
              {tr('Aucun message. Commencez la conversation !')}</Text>
          </View>
        ) : (
          msgs.map(m => (
            <View key={m.id} style={[styles.bubbleRow, m.me ? styles.rowMe : styles.rowThem]}>
              <View style={[styles.bubble, m.me ? styles.bubbleMe : styles.bubbleThem]}>
                {POSITION.test(m.text) ? (
                  <Pressable
                    accessibilityRole="link" accessibilityLabel={tr('Voir la position sur la carte')}
                    style={styles.position}
                    onPress={() => Linking.openURL(m.text.match(POSITION)![0])}
                  >
                    <View style={styles.positionIcon}><MapPin size={20} color={colors.vertDark} /></View>
                    <View style={{ flexShrink: 1 }}>
                      <Text style={[text.bodyMd, { color: m.me ? colors.white : colors.encre }]}>{tr('Position partagée')}</Text>
                      <Text style={[text.small, { color: m.me ? '#D5F0E3' : colors.vertDark, textDecorationLine: 'underline' }]}>{tr('Ouvrir la carte')}</Text>
                    </View>
                  </Pressable>
                ) : (
                  <Text style={[text.body, { color: m.me ? colors.white : colors.encre }]}>{m.text}</Text>
                )}
                <Text style={[text.label, { color: m.me ? '#D5F0E3' : colors.textMuted, marginTop: 4, fontSize: 11, lineHeight: 15 }]}>
                  {m.time}
                </Text>
              </View>
            </View>
          ))
        )}
      </ScrollView>

      <KeyboardAvoidingView behavior="padding">
        {!!warning && <Text style={styles.warningText}>{warning}</Text>}
        <View style={[styles.composer, inset]}>
          <Pressable accessibilityRole="button" accessibilityLabel={tr('Partager ma position')} style={[styles.locBtn, !requestId && { opacity: 0.5 }]} onPress={shareLocation} disabled={!requestId || sending || locating}>
            {locating ? <ActivityIndicator size="small" color={colors.vert} /> : <MapPin size={20} color={colors.vert} />}
          </Pressable>
          <TextInput
            style={styles.input}
            accessibilityLabel={tr('Votre message')}
            placeholder={requestId ? tr('Message…') : tr('Aucune conversation active')}
            placeholderTextColor={colors.textMuted}
            value={draft}
            onChangeText={(v) => { setDraft(v); if (warning) setWarning(''); }}
            onSubmitEditing={send}
            editable={!!requestId}
          />
          <Pressable accessibilityRole="button" accessibilityLabel={tr('Envoyer')} style={[styles.sendBtn, (!requestId || sending) && { opacity: 0.5 }]} onPress={send} disabled={!requestId || sending}>
            <Send size={18} color={colors.white} />
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.creme },
  header: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.lg, paddingVertical: spacing.md, borderBottomWidth: 1, borderBottomColor: colors.border },
  back: { width: 44, height: 44, borderRadius: radii.md, backgroundColor: colors.white, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' },
  avatar: { width: 40, height: 40, borderRadius: radii.md, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  safetyBanner: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, backgroundColor: '#F2FBF6', paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, borderBottomWidth: 1, borderBottomColor: colors.border },
  scroll: { paddingHorizontal: spacing.lg, gap: spacing.md, paddingVertical: spacing.lg },
  empty: { alignItems: 'center', paddingTop: spacing.xxxl },
  bubbleRow: { flexDirection: 'row' },
  rowMe: { justifyContent: 'flex-end' },
  rowThem: { justifyContent: 'flex-start' },
  bubble: { maxWidth: '78%', padding: spacing.md, borderRadius: radii.lg },
  bubbleMe: { backgroundColor: colors.vertDark, borderBottomRightRadius: 4 },
  bubbleThem: { backgroundColor: colors.white, borderWidth: 1, borderColor: colors.border, borderBottomLeftRadius: 4 },
  position: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 44 },
  positionIcon: { width: 40, height: 40, borderRadius: radii.md, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  warningText: { color: colors.terreDark, fontSize: 13, textAlign: 'center', paddingHorizontal: spacing.lg, paddingTop: spacing.sm },
  composer: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, padding: spacing.md, borderTopWidth: 1, borderTopColor: colors.border, backgroundColor: colors.creme },
  locBtn: { width: 44, height: 44, borderRadius: radii.md, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  input: { flex: 1, height: 44, backgroundColor: colors.white, borderWidth: 1, borderColor: colors.border, borderRadius: radii.pill, paddingHorizontal: spacing.lg, ...text.body, color: colors.encre },
  sendBtn: { width: 44, height: 44, borderRadius: radii.md, backgroundColor: colors.vertDark, alignItems: 'center', justifyContent: 'center' },
});
