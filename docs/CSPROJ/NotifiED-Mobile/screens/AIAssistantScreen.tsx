import React, { useEffect, useRef, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  Alert,
  ActivityIndicator,
  Animated,
  Easing,
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useNavigation } from '@react-navigation/native';
import { supabase } from '../utils/supabase';
import { colors, radius, shadow, spacing } from '../theme';
import Icon from '../components/Icon';

type AssistantAction = { type: 'register_event' | 'save_event' | 'unsave_event' | 'follow_organization' | 'unfollow_organization'; targetId: string; title: string };
type Message = { id: string; role: 'user' | 'assistant'; content: string; action?: AssistantAction; suggestions?: string[] };

function renderAssistantMessage(content: string) {
  return content.split(/(\*\*[^*]+\*\*)/g).map((part, index) => {
    const isBold = part.startsWith('**') && part.endsWith('**');
    return isBold
      ? <Text key={index} style={{ fontWeight: '800' }}>{part.slice(2, -2)}</Text>
      : part;
  });
}
const CHAT_HISTORY_PREFIX = 'notified:ramsey-history:v1:';
const MAX_SAVED_MESSAGES = 50;

function asksAboutNotifications(value: string) {
  return /\b(notif|notification|notifications|notice|notices|alert|alerts|bell|inbox|unread)\b|\bwhat(?:'s| is) in my (?:notif|notification|alert)|\bmay (?:notif|notification|alert)|\bano (?:ang )?(?:notif|notification|alert)|\bnotifications? ko\b/i.test(value);
}

const STARTERS = [
  'What events are happening today?',
  'Where is the next campus event?',
  'Recommend an event for me',
  'Recommend an organization for me',
  'What are in my notifications?',
];

export default function AIAssistantScreen() {
  const navigation = useNavigation<any>();
  const insets = useSafeAreaInsets();
  const { width: windowWidth, height } = useWindowDimensions();
  const listRef = useRef<any>(null);
  const [expanded, setExpanded] = useState(false);
  const entrance = useRef(new Animated.Value(0)).current;
  const expansion = useRef(new Animated.Value(0)).current;
  const panelWidth = Math.min(windowWidth - 40, 350);
  const panelHeight = Math.min(500, Math.max(340, height * 0.54));
  const panelBottom = insets.bottom + 148;
  const panelTop = Math.max(insets.top + 12, height - panelBottom - panelHeight);

  useEffect(() => {
    Animated.timing(entrance, { toValue: 1, duration: 250, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [entrance]);
  const [messages, setMessages] = useState<Message[]>([{
    id: 'welcome',
    role: 'assistant',
    content: 'Hi, I’m Ramsey! I can help you find approved campus events, check event details, summarize your in-app notifications, or open an event registration form.',
  }]);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [historyKey, setHistoryKey] = useState<string | null>(null);
  const [historyLoaded, setHistoryLoaded] = useState(false);

  useEffect(() => {
    let active = true;
    async function restoreConversation() {
      try {
        const { data: { user } } = await supabase.auth.getUser();
        if (!user) return;
        const key = `${CHAT_HISTORY_PREFIX}${user.id}`;
        const saved = await AsyncStorage.getItem(key);
        let restored: Message[] = [];
        if (saved) {
          const parsed: unknown = JSON.parse(saved);
          if (Array.isArray(parsed)) {
            restored = parsed
              .filter((item): item is Message => Boolean(item)
                && typeof item === 'object'
                && ((item as Message).role === 'user' || (item as Message).role === 'assistant')
                && typeof (item as Message).content === 'string')
              .slice(-MAX_SAVED_MESSAGES)
              .map((item, index) => ({ id: `history-${index}`, role: item.role, content: item.content }));
          }
        }
        if (active) {
          setHistoryKey(key);
          setMessages((current) => [current[0], ...restored]);
        }
      } catch (error) {
        console.warn('Could not restore Ramsey conversation', error);
      } finally {
        if (active) setHistoryLoaded(true);
      }
    }
    void restoreConversation();
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!historyLoaded || !historyKey) return;
    const saved = messages
      .filter((message) => message.id !== 'welcome')
      .slice(-MAX_SAVED_MESSAGES)
      .map(({ role, content }) => ({ role, content }));
    void AsyncStorage.setItem(historyKey, JSON.stringify(saved)).catch((error) => {
      console.warn('Could not save Ramsey conversation', error);
    });
  }, [historyKey, historyLoaded, messages]);

  useEffect(() => {
    const timer = setTimeout(() => listRef.current?.scrollToEnd({ animated: true }), 80);
    return () => clearTimeout(timer);
  }, [messages, sending]);

  async function sendMessage(value = draft) {
    const text = value.trim();
    if (!text || sending || !historyLoaded) return;

    const userMessage: Message = { id: `${Date.now()}-user`, role: 'user', content: text };
    const conversation = [...messages, userMessage];
    setMessages(conversation);
    setDraft('');
    setSending(true);

    try {
      const { data, error } = await supabase.functions.invoke('ai-event-assistant', {
        body: {
          messages: conversation.slice(-12).map(({ role, content }) => ({ role, content })),
          // Ramsey fetches only this signed-in student's current notice summaries
          // when the latest question is about notifications.
          include_notifications: asksAboutNotifications(text),
        },
      });
      if (error) throw error;
      const reply = typeof data?.reply === 'string' && data.reply.trim()
        ? data.reply.trim()
        : 'I couldn?t find an answer in the event information currently available.';
      const action = ['register_event', 'save_event', 'unsave_event', 'follow_organization', 'unfollow_organization'].includes(data?.action?.type)
        && typeof data.action.targetId === 'string'
        && typeof data.action.title === 'string'
        ? data.action as AssistantAction
        : undefined;
      setMessages((current) => [...current, {
        id: `${Date.now()}-assistant`,
        role: 'assistant',
        content: action?.type === 'register_event' ? `Registering you for ${action.title} now.` : reply,
        action: action?.type === 'register_event' ? undefined : action,
        suggestions: Array.isArray(data?.suggestions)
          ? data.suggestions.filter((item: unknown): item is string => typeof item === 'string').slice(0, 3)
          : undefined,
      }]);
      // The student's explicit registration request is consent to submit using the validated RPC.
      if (action?.type === 'register_event') void performAssistantAction(action);
    } catch (error) {
      console.warn('Event assistant request failed', error);
      setMessages((current) => [...current, {
        id: `${Date.now()}-error`,
        role: 'assistant',
        content: 'I can’t reach the event assistant right now. Please try again in a moment.',
      }]);
    } finally {
      setSending(false);
    }
  }

  function clearConversation() {
    Alert.alert('Clear conversation?', 'Ramsey’s saved chat on this device will be deleted.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Clear', style: 'destructive', onPress: () => setMessages((current) => [current[0]]) },
    ]);
  }

  function confirmAssistantAction(action: AssistantAction) {
    const isRegistration = action.type === 'register_event';
    const isSave = action.type === 'save_event' || action.type === 'unsave_event';
    const affirmative = action.type === 'save_event' || action.type === 'follow_organization';
    Alert.alert(
      isRegistration ? 'Confirm registration' : isSave ? (affirmative ? 'Save event?' : 'Remove saved event?') : (affirmative ? 'Follow organization?' : 'Unfollow organization?'),
      isRegistration
        ? `Ramsey will submit your registration for “${action.title}” using your student profile. Continue?`
        : isSave
          ? `${affirmative ? 'Add' : 'Remove'} “${action.title}” ${affirmative ? 'to' : 'from'} your saved events?`
          : `${affirmative ? 'Follow' : 'Unfollow'} “${action.title}”?`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Confirm', onPress: () => { void performAssistantAction(action); } },
      ],
    );
  }

  async function performAssistantAction(action: AssistantAction) {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error('Please sign in again to continue.');
      let error: { message?: string } | null = null;
      if (action.type === 'register_event') {
        const { data: student, error: profileError } = await supabase.from('student')
          .select('full_name,email,student_number,program_name,year_level,section').eq('id', user.id).maybeSingle();
        if (profileError) throw profileError;
        if (!student?.full_name || !student.email || !student.student_number || !student.program_name || !student.section) {
          throw new Error('Complete your name, email, student number, program, and section in Profile Setup first.');
        }
        const result = await supabase.rpc('register_mobile_event', {
          p_event_id: action.targetId,
          p_attendee: {
            attendee_name: student.full_name,
            attendee_student_number: student.student_number,
            attendee_email: student.email,
            attendee_program: student.program_name,
            attendee_year_level: student.year_level ? String(student.year_level) : null,
            attendee_section: student.section,
          },
        });
        error = result.error;
      } else if (action.type === 'save_event' || action.type === 'unsave_event') {
        const result = action.type === 'save_event'
          ? await supabase.from('student_saved_events').insert({ student_id: user.id, event_id: action.targetId })
          : await supabase.from('student_saved_events').delete().eq('student_id', user.id).eq('event_id', action.targetId);
        error = result.error;
      } else {
        const result = action.type === 'follow_organization'
          ? await supabase.from('student_followed_organizations').upsert(
              { student_id: user.id, organization_id: action.targetId },
              { onConflict: 'student_id,organization_id', ignoreDuplicates: true },
            )
          : await supabase.from('student_followed_organizations').delete().eq('student_id', user.id).eq('organization_id', action.targetId);
        error = result.error;
      }
      if (error) throw new Error(error.message || 'The action could not be completed.');
      const completed = action.type === 'register_event' ? `You’re registered for ${action.title}.`
        : action.type === 'save_event' ? `Saved ${action.title} to your events.`
          : action.type === 'unsave_event' ? `Removed ${action.title} from your saved events.`
            : action.type === 'follow_organization' ? `You’re now following ${action.title}.`
              : `You unfollowed ${action.title}.`;
      setMessages((current) => [...current, { id: `${Date.now()}-action`, role: 'assistant', content: completed }]);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Please try again.';
      if (action.type === 'register_event') {
        setMessages((current) => [...current, { id: `${Date.now()}-action-error`, role: 'assistant', content: `I could not complete your registration. ${message}` }]);
      } else {
        Alert.alert('Action not completed', message);
      }
    }
  }

  function closeAssistant() {
    Animated.timing(entrance, { toValue: 0, duration: 170, easing: Easing.in(Easing.cubic), useNativeDriver: true })
      .start(({ finished }) => { if (finished) navigation.goBack(); });
  }

  function toggleExpanded() {
    const next = !expanded;
    setExpanded(next);
    Animated.spring(expansion, { toValue: next ? 1 : 0, speed: 18, bounciness: 3, useNativeDriver: false }).start();
  }

  const panelLayout = {
    top: expansion.interpolate({ inputRange: [0, 1], outputRange: [panelTop, 0] }),
    right: expansion.interpolate({ inputRange: [0, 1], outputRange: [14, 0] }),
    bottom: expansion.interpolate({ inputRange: [0, 1], outputRange: [panelBottom, 0] }),
    width: expansion.interpolate({ inputRange: [0, 1], outputRange: [panelWidth, windowWidth] }),
    borderTopLeftRadius: expansion.interpolate({ inputRange: [0, 1], outputRange: [22, 0] }),
    borderTopRightRadius: expansion.interpolate({ inputRange: [0, 1], outputRange: [22, 0] }),
  };

  return (
    <View pointerEvents="box-none" style={styles.overlay}>
      <Animated.View pointerEvents="box-none" style={[StyleSheet.absoluteFill, { opacity: entrance, transform: [{ translateY: entrance.interpolate({ inputRange: [0, 1], outputRange: [26, 0] }) }] }]}>
      <Animated.View style={[styles.panel, panelLayout]}>
        <KeyboardAvoidingView style={[styles.flex, expanded && { paddingTop: insets.top, paddingBottom: insets.bottom }]} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <View style={styles.header}>
            <Image source={require('../assets/ramsey-mascot.png')} resizeMode="contain" style={styles.headerAvatar} accessibilityLabel="Ramsey mascot" />
            <View style={styles.headerCopy}>
              <Text style={styles.headerTitle}>Ramsey</Text>
              <Text style={styles.headerSubtitle}>Campus events · AI support</Text>
            </View>
            <TouchableOpacity onPress={clearConversation} style={styles.headerIconButton} accessibilityRole="button" accessibilityLabel="Clear conversation">
              <Text style={styles.clearGlyph}>↻</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={toggleExpanded} style={styles.headerIconButton} accessibilityRole="button" accessibilityLabel={expanded ? 'Return to popup size' : 'Expand to full screen'}>
              <ExpandIcon expanded={expanded} />
            </TouchableOpacity>
            <TouchableOpacity onPress={closeAssistant} style={styles.headerIconButton} accessibilityRole="button" accessibilityLabel="Close Ramsey assistant">
              <Text style={styles.closeGlyph}>×</Text>
            </TouchableOpacity>
          </View>

        <ScrollView
          ref={listRef}
          style={styles.flex}
          contentContainerStyle={styles.messages}
          keyboardShouldPersistTaps="handled"
        >
          <Text style={styles.disclaimer}>Ramsey can use your profile, campus events, organizations, saved items, follows, and recent chat to help with NotifiED. Chat history stays on this device; recent messages and the profile details needed for your request are sent to the AI service. A clear request to register submits your registration; Ramsey asks before changing saved events or organization follows.</Text>
          {messages.map((message) => (
            <View key={message.id} style={[styles.messageRow, message.role === 'user' && styles.userRow]}>
              <View style={[styles.bubble, message.role === 'user' ? styles.userBubble : styles.assistantBubble]}>
                <Text style={[styles.messageText, message.role === 'user' && styles.userMessageText]}>
                  {message.role === 'assistant' ? renderAssistantMessage(message.content) : message.content}
                </Text>
                {message.action ? (
                  <Pressable style={styles.actionButton} onPress={() => confirmAssistantAction(message.action!)} accessibilityRole="button">
                    <Icon name={message.action.type.includes('organization') ? 'organizations' : message.action.type.includes('save') ? 'bookmark' : 'calendar'} size={17} color={colors.primary} />
                    <Text style={styles.actionButtonText}>{message.action.type === 'register_event' ? 'Confirm registration' : message.action.type === 'save_event' ? 'Save event' : message.action.type === 'unsave_event' ? 'Remove saved event' : message.action.type === 'follow_organization' ? 'Follow organization' : 'Unfollow organization'}</Text>
                  </Pressable>
                ) : null}
                {message.role === 'assistant' && message.suggestions?.length ? (
                  <View style={styles.followUps}>
                    {message.suggestions.map((suggestion) => (
                      <TouchableOpacity key={suggestion} style={styles.followUp} onPress={() => void sendMessage(suggestion)} disabled={sending} accessibilityRole="button">
                        <Text style={styles.followUpText}>{suggestion}</Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                ) : null}
              </View>
            </View>
          ))}
          {sending ? (
            <View style={styles.messageRow}>
              <View style={[styles.bubble, styles.assistantBubble, styles.typing]}>
                <ActivityIndicator size="small" color={colors.primary} />
                <Text style={styles.typingText}>Thinking...</Text>
              </View>
            </View>
          ) : null}
          {messages.length === 1 ? (
            <View style={styles.starters}>
              {STARTERS.map((starter) => (
                <TouchableOpacity key={starter} style={styles.starter} onPress={() => void sendMessage(starter)}>
                  <Text style={styles.starterText}>{starter}</Text>
                </TouchableOpacity>
              ))}
            </View>
          ) : null}
        </ScrollView>

        <View style={styles.composer}>
          <TextInput
            value={draft}
            onChangeText={setDraft}
            placeholder="Ask about campus events…"
            placeholderTextColor={colors.textMuted}
            style={styles.input}
            multiline
            maxLength={1000}
            editable={!sending && historyLoaded}
            onSubmitEditing={() => void sendMessage()}
            accessibilityLabel="Message the NotifiED assistant"
          />
          <TouchableOpacity
            onPress={() => void sendMessage()}
            disabled={!draft.trim() || sending}
            style={[styles.sendButton, (!draft.trim() || sending) && styles.sendDisabled]}
            accessibilityRole="button"
            accessibilityLabel="Send message"
          >
            <Icon name="sparkle" size={20} color={colors.onPrimary} />
          </TouchableOpacity>
          </View>
        </KeyboardAvoidingView>
      </Animated.View>
      {!expanded ? (
        <TouchableOpacity onPress={closeAssistant} style={[styles.floatingClose, { bottom: insets.bottom + 80 }]} accessibilityRole="button" accessibilityLabel="Close Ramsey assistant">
          <Text style={styles.floatingCloseGlyph}>×</Text>
        </TouchableOpacity>
      ) : null}
      </Animated.View>
    </View>
  );
}

function ExpandIcon({ expanded }: { expanded: boolean }) {
  const corners = expanded
    ? [styles.collapseTopLeft, styles.collapseTopRight, styles.collapseBottomLeft, styles.collapseBottomRight]
    : [styles.expandTopLeft, styles.expandTopRight, styles.expandBottomLeft, styles.expandBottomRight];
  return <View style={styles.expandIcon} accessibilityElementsHidden>{corners.map((corner, index) => <View key={index} style={[styles.expandCorner, corner]} />)}</View>;
}

const styles = StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'transparent' },
  panel: { position: 'absolute', overflow: 'hidden', backgroundColor: colors.background, borderWidth: 1, borderColor: colors.border, elevation: 18, shadowColor: colors.primaryDeep, shadowOpacity: 0.18, shadowRadius: 18, shadowOffset: { width: 0, height: 7 } },
  flex: { flex: 1 },
  header: { minHeight: 58, paddingHorizontal: spacing.md, flexDirection: 'row', alignItems: 'center', backgroundColor: colors.primary, borderBottomWidth: 1, borderBottomColor: colors.primaryDeep },
  headerIconButton: { width: 38, height: 42, marginLeft: 3, alignItems: 'center', justifyContent: 'center' },
  closeGlyph: { color: colors.onPrimary, fontSize: 29, lineHeight: 34, fontWeight: '400' },
  clearGlyph: { color: colors.onPrimary, fontSize: 23, lineHeight: 28, fontWeight: '500' },
  floatingClose: { position: 'absolute', right: 18, width: 54, height: 54, borderRadius: 27, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primary, elevation: 10, shadowColor: colors.primaryDeep, shadowOpacity: 0.22, shadowRadius: 10, shadowOffset: { width: 0, height: 4 } },
  floatingCloseGlyph: { color: colors.onPrimary, fontSize: 31, lineHeight: 36, fontWeight: '400' },
  headerAvatar: { width: 36, height: 36, marginRight: spacing.sm, borderRadius: 18, backgroundColor: colors.surface, borderColor: colors.accent, borderWidth: 1.5 },
  headerCopy: { flex: 1 },
  headerTitle: { color: colors.onPrimary, fontSize: 15, fontWeight: '800' },
  headerSubtitle: { color: '#DCE9F7', fontSize: 11, marginTop: 2 },
  expandIcon: { width: 17, height: 17, position: 'relative' },
  expandCorner: { position: 'absolute', width: 7, height: 7, borderColor: colors.onPrimary },
  expandTopLeft: { top: 0, left: 0, borderTopWidth: 2, borderLeftWidth: 2 },
  expandTopRight: { top: 0, right: 0, borderTopWidth: 2, borderRightWidth: 2 },
  expandBottomLeft: { bottom: 0, left: 0, borderBottomWidth: 2, borderLeftWidth: 2 },
  expandBottomRight: { bottom: 0, right: 0, borderBottomWidth: 2, borderRightWidth: 2 },
  collapseTopLeft: { top: 2, left: 2, borderTopWidth: 2, borderLeftWidth: 2 },
  collapseTopRight: { top: 2, right: 2, borderTopWidth: 2, borderRightWidth: 2 },
  collapseBottomLeft: { bottom: 2, left: 2, borderBottomWidth: 2, borderLeftWidth: 2 },
  collapseBottomRight: { bottom: 2, right: 2, borderBottomWidth: 2, borderRightWidth: 2 },
  messages: { padding: spacing.lg, paddingBottom: spacing.xl, gap: spacing.md },
  disclaimer: { color: colors.textMuted, fontSize: 12, lineHeight: 18, marginBottom: spacing.xs },
  messageRow: { alignItems: 'flex-start' },
  userRow: { alignItems: 'flex-end' },
  bubble: { maxWidth: '88%', padding: spacing.md, borderRadius: radius.card },
  assistantBubble: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border, ...shadow.card },
  userBubble: { backgroundColor: colors.primary, borderBottomRightRadius: 6 },
  messageText: { color: colors.text, fontSize: 15, lineHeight: 22 },
  userMessageText: { color: colors.onPrimary },
  actionButton: { minHeight: 42, marginTop: spacing.md, paddingHorizontal: spacing.md, borderRadius: radius.button, backgroundColor: colors.accentSoft, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm },
  actionButtonText: { color: colors.primary, fontSize: 14, fontWeight: '800' },
  typing: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  typingText: { color: colors.textMuted, fontSize: 13 },
  starters: { gap: spacing.sm, marginTop: spacing.sm },
  starter: { alignSelf: 'flex-start', maxWidth: '95%', paddingHorizontal: spacing.md, paddingVertical: spacing.sm, borderRadius: radius.pill, borderColor: colors.border, borderWidth: 1, backgroundColor: colors.surface },
  starterText: { color: colors.primary, fontSize: 13, fontWeight: '700' },
  followUps: { gap: spacing.xs, marginTop: spacing.sm },
  followUp: { alignSelf: 'flex-start', maxWidth: '100%', paddingHorizontal: spacing.sm, paddingVertical: 7, borderRadius: radius.pill, borderColor: colors.border, borderWidth: 1, backgroundColor: colors.background },
  followUpText: { color: colors.primary, fontSize: 12, fontWeight: '700' },
  composer: { paddingHorizontal: spacing.md, paddingTop: spacing.sm, paddingBottom: spacing.sm, minHeight: 68, backgroundColor: colors.surface, borderTopWidth: 1, borderTopColor: colors.divider, flexDirection: 'row', alignItems: 'flex-end', gap: spacing.sm },
  input: { flex: 1, maxHeight: 110, minHeight: 44, paddingHorizontal: spacing.md, paddingTop: 11, paddingBottom: 10, borderRadius: 22, backgroundColor: colors.background, borderColor: colors.border, borderWidth: 1, color: colors.text, fontSize: 15 },
  sendButton: { width: 44, height: 44, borderRadius: 22, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
  sendDisabled: { opacity: 0.45 },
});
