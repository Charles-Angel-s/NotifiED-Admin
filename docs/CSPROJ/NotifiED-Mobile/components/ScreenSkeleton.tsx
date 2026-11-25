import React, { useEffect, useRef } from 'react';
import { Animated, ScrollView, StyleSheet, View, type ViewStyle } from 'react-native';
import { SafeAreaView, type Edge } from 'react-native-safe-area-context';
import { colors, radius, spacing } from '../theme';

type SkeletonVariant = 'app' | 'dashboard' | 'feed' | 'calendar' | 'directory' | 'profile' | 'notifications' | 'setup';

function Block({ style }: { style?: ViewStyle }) {
  const opacity = useRef(new Animated.Value(0.55)).current;

  useEffect(() => {
    const animation = Animated.loop(Animated.sequence([
      Animated.timing(opacity, { toValue: 1, duration: 650, useNativeDriver: true }),
      Animated.timing(opacity, { toValue: 0.55, duration: 650, useNativeDriver: true }),
    ]));
    animation.start();
    return () => animation.stop();
  }, [opacity]);

  return <Animated.View accessibilityLabel="Loading" style={[styles.block, style, { opacity }]} />;
}

function Lines({ widths = ['100%', '78%'], gap = 9 }: { widths?: (string | number)[]; gap?: number }) {
  return <View style={{ gap }}>{widths.map((width, index) => <Block key={index} style={{ width: width as ViewStyle['width'], height: 12 }} />)}</View>;
}

function Card({ children, style }: { children: React.ReactNode; style?: ViewStyle }) {
  return <View style={[styles.card, style]}>{children}</View>;
}

function FeedCard({ image = false, style }: { image?: boolean; style?: ViewStyle }) {
  return <Card style={style}>
    {image ? <Block style={styles.poster} /> : null}
    <View style={styles.row}>
      <Block style={styles.avatar} />
      <View style={styles.flex}><Lines widths={['72%', '96%', '54%']} /></View>
    </View>
    <Lines widths={['100%', '86%']} />
  </Card>;
}

function SkeletonContent({ variant }: { variant: SkeletonVariant }) {
  if (variant === 'app') {
    return <View style={styles.center}><Block style={{ width: 210, height: 28 }} /><Block style={{ width: '80%', height: 16 }} /></View>;
  }
  if (variant === 'dashboard') return <>
    <Header />
    <View style={styles.greeting}><Block style={{ width: '82%', height: 28 }} /><Block style={{ width: '66%', height: 14 }} /></View>
    <FeedCard image />
    <View style={styles.twoColumns}><FeedCard style={styles.halfCard} /><FeedCard style={styles.halfCard} /></View>
  </>;
  if (variant === 'feed') return <>
    <Block style={{ width: 110, height: 12, marginBottom: spacing.sm }} />
    <Block style={{ width: 180, height: 28, marginBottom: spacing.sm }} />
    <Lines widths={['92%', '74%']} />
    <Block style={styles.search} />
    <View style={styles.row}><Block style={styles.pill} /><Block style={styles.pill} /><Block style={styles.pill} /></View>
    <FeedCard image /><FeedCard image />
  </>;
  if (variant === 'calendar') return <>
    <Header />
    <View style={styles.row}><Block style={{ width: '48%', height: 27 }} /><Block style={{ width: 116, height: 42, borderRadius: 15 }} /></View>
    <Block style={{ height: 48, borderRadius: radius.button }} />
    <Card><View style={styles.calendarGrid}>{Array.from({ length: 35 }, (_, index) => <Block key={index} style={styles.calendarCell} />)}</View></Card>
    <Lines widths={['54%', '82%', '91%', '68%']} />
  </>;
  if (variant === 'directory') return <>
    <Block style={{ width: 120, height: 12 }} /><Block style={{ width: 190, height: 28 }} />
    <Lines widths={['95%', '66%']} /><Block style={styles.search} />
    <View style={styles.row}><Block style={styles.pill} /><Block style={styles.pill} /><Block style={styles.pill} /></View>
    <View style={styles.twoColumns}><FeedCard style={styles.halfCard} /><FeedCard style={styles.halfCard} /><FeedCard style={styles.halfCard} /><FeedCard style={styles.halfCard} /></View>
  </>;
  if (variant === 'profile') return <>
    <Header />
    <Card><View style={styles.profileHero}><Block style={{ width: 76, height: 76, borderRadius: 38 }} /><Lines widths={['160px', '110px']} /></View>
      {Array.from({ length: 5 }, (_, index) => <View key={index} style={styles.profileRow}><Block style={{ width: 100, height: 10 }} /><Block style={{ width: '82%', height: 16 }} /></View>)}
    </Card>
    <Block style={{ height: 48, borderRadius: radius.button }} />
  </>;
  if (variant === 'notifications') return <>
    <Header />
    {Array.from({ length: 4 }, (_, index) => <Card key={index}><View style={styles.row}><Block style={styles.avatar} /><View style={styles.flex}><Lines widths={['62%', '100%', '76%']} /></View></View></Card>)}
  </>;
  return <>
    <View style={styles.setupHero}><Block style={{ width: 105, height: 18 }} /><Block style={{ width: '78%', height: 26 }} /><Block style={{ width: '86%', height: 14 }} /><View style={styles.row}><Block style={styles.step} /><Block style={styles.step} /><Block style={styles.step} /></View></View>
    <Card>{Array.from({ length: 5 }, (_, index) => <View key={index} style={styles.formRow}><Block style={{ width: 84, height: 10 }} /><Block style={{ height: 42, borderRadius: 12 }} /></View>)}</Card>
  </>;
}

function Header() {
  return <View style={styles.header}><Block style={{ width: 132, height: 26 }} /><View style={styles.row}><Block style={styles.headerIcon} /><Block style={styles.headerIcon} /><Block style={styles.headerIcon} /></View></View>;
}

export default function ScreenSkeleton({ variant = 'app' }: { variant?: SkeletonVariant }) {
  const edges: Edge[] = variant === 'setup' || variant === 'notifications' ? ['top', 'bottom'] : ['top'];
  return <SafeAreaView style={styles.screen} edges={edges}>
    <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
      <SkeletonContent variant={variant} />
    </ScrollView>
  </SafeAreaView>;
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background },
  content: { flex: 1, paddingHorizontal: spacing.lg, paddingTop: spacing.md, paddingBottom: spacing.xl, gap: spacing.md },
  block: { backgroundColor: '#DCE5F0', borderRadius: 8, maxWidth: '100%' },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.md },
  header: { minHeight: 62, borderBottomWidth: 1, borderBottomColor: colors.border, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  headerIcon: { width: 30, height: 30, borderRadius: 15, marginLeft: 8 },
  greeting: { gap: spacing.sm, paddingVertical: spacing.md },
  card: { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: radius.card, padding: spacing.md, gap: spacing.md },
  poster: { width: '100%', height: 138, borderRadius: 14 },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  flex: { flex: 1, gap: spacing.sm },
  avatar: { width: 42, height: 42, borderRadius: 21 },
  twoColumns: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md },
  halfCard: { width: '47%' },
  search: { height: 48, borderRadius: 14 },
  pill: { width: 78, height: 34, borderRadius: 18 },
  calendarGrid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: 8 },
  calendarCell: { width: '12%', height: 34, borderRadius: 17 },
  profileHero: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  profileRow: { borderTopWidth: 1, borderTopColor: colors.divider, paddingTop: spacing.md, gap: spacing.sm },
  setupHero: { backgroundColor: colors.primaryTint, padding: spacing.lg, borderRadius: radius.card, gap: spacing.md },
  step: { flex: 1, height: 8, borderRadius: 5 },
  formRow: { gap: spacing.sm },
});
