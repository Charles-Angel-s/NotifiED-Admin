import React from 'react';
import { StyleSheet, Text, View } from 'react-native';

export type IconName = 'home' | 'event' | 'calendar' | 'organizations' | 'profile' | 'mail' | 'bell' | 'search' | 'bookmark' | 'star' | 'check' | 'location' | 'sparkle' | 'lock' | 'qrScan';

type Props = { name: IconName; size?: number; color?: string; filled?: boolean };

// A compact, dependency-free outline icon set. All marks share the same stroke weight.
export default function Icon({ name, size = 22, color = '#0B3A6E', filled = false }: Props) {
  const stroke = Math.max(1.6, size * 0.085);
  const line = { backgroundColor: color };
  const shell = { width: size, height: size };

  if (name === 'home') return <View style={[styles.base, shell]}>
    <View style={[styles.roofLeft, { borderColor: color, borderTopWidth: stroke, borderLeftWidth: stroke }]} />
    <View style={[styles.roofRight, { borderColor: color, borderTopWidth: stroke, borderRightWidth: stroke }]} />
    <View style={[styles.house, { borderColor: color, borderWidth: stroke, borderTopWidth: 0 }]} />
    <View style={[styles.door, { borderColor: color, borderWidth: stroke }]} />
  </View>;

  if (name === 'calendar' || name === 'event') return <View style={[styles.base, shell]}>
    <View style={[styles.calendarFrame, { borderColor: color, borderWidth: stroke, borderRadius: size * 0.16 }]} />
    <View style={[styles.calendarRule, { backgroundColor: color, height: stroke }]} />
    <View style={[styles.ring, styles.ringLeft, { backgroundColor: color, width: stroke, height: size * 0.22, top: size * 0.03 }]} />
    <View style={[styles.ring, styles.ringRight, { backgroundColor: color, width: stroke, height: size * 0.22, top: size * 0.03 }]} />
    {[0, 1, 2, 3].map((cell) => <View key={cell} style={[styles.calendarCell, { backgroundColor: color, width: size * 0.12, height: size * 0.12, left: size * (cell % 2 ? 0.59 : 0.29), top: size * (cell < 2 ? 0.49 : 0.69) }]} />)}
    {name === 'event' && <View style={[styles.calendarAccent, { backgroundColor: '#F2C94C', width: size * 0.2, height: size * 0.2, borderRadius: size * 0.1 }]} />}
  </View>;

  if (name === 'organizations') return <View style={[styles.base, shell]}>
    <View style={[styles.personHead, { borderColor: color, borderWidth: stroke, width: size * 0.27, height: size * 0.27, left: size * 0.36, top: size * 0.1 }]} />
    <View style={[styles.personShoulders, { borderColor: color, borderWidth: stroke, width: size * 0.48, height: size * 0.28, left: size * 0.25, top: size * 0.45 }]} />
    <View style={[styles.smallHead, { borderColor: color, borderWidth: stroke, width: size * 0.21, height: size * 0.21, left: size * 0.04, top: size * 0.31 }]} />
    <View style={[styles.smallHead, { borderColor: color, borderWidth: stroke, width: size * 0.21, height: size * 0.21, right: size * 0.04, top: size * 0.31 }]} />
    <View style={[styles.smallShoulders, { borderColor: color, borderWidth: stroke, left: 0, top: size * 0.61 }]} />
    <View style={[styles.smallShoulders, { borderColor: color, borderWidth: stroke, right: 0, top: size * 0.61 }]} />
  </View>;

  if (name === 'profile') return <View style={[styles.base, shell]}>
    <View style={[styles.profileHead, { borderColor: color, borderWidth: stroke, width: size * 0.34, height: size * 0.34, top: size * 0.08 }]} />
    <View style={[styles.profileBody, { borderColor: color, borderWidth: stroke, width: size * 0.75, height: size * 0.38, bottom: size * 0.02 }]} />
  </View>;

  if (name === 'mail') return <View style={[styles.base, shell]}>
    <View style={[styles.mailFrame, { borderColor: color, borderWidth: stroke, borderRadius: size * 0.12 }]} />
    <View style={[styles.mailFoldLeft, { backgroundColor: color, height: stroke, width: size * 0.38 }]} />
    <View style={[styles.mailFoldRight, { backgroundColor: color, height: stroke, width: size * 0.38 }]} />
  </View>;

  if (name === 'bell') return <View style={[styles.base, shell]}>
    <View style={[styles.bellBody, { borderColor: color, borderWidth: stroke, width: size * 0.64, height: size * 0.62, top: size * 0.14, borderTopLeftRadius: size * 0.34, borderTopRightRadius: size * 0.34 }]} />
    <View style={[styles.bellBase, { backgroundColor: color, width: size * 0.82, height: stroke, bottom: size * 0.19, borderRadius: stroke }]} />
    <View style={[styles.bellClapper, { backgroundColor: color, width: size * 0.16, height: size * 0.12, bottom: size * 0.03, borderRadius: size * 0.08 }]} />
  </View>;

  if (name === 'search') return <View style={[styles.base, shell]}>
    <View style={[styles.searchLens, { borderColor: color, borderWidth: stroke, width: size * 0.64, height: size * 0.64, left: size * 0.02, top: size * 0.02 }]} />
    <View style={[styles.searchHandle, line, { width: size * 0.38, height: stroke, right: 0, bottom: size * 0.12 }]} />
  </View>;

  if (name === 'bookmark') return <View style={[styles.base, shell]}>
    <View style={[styles.bookmarkFrame, { borderColor: color, borderWidth: stroke, width: size * 0.58, height: size * 0.82, borderRadius: size * 0.08 }]} />
    <View style={[styles.bookmarkNotch, { borderBottomColor: color, borderBottomWidth: stroke, borderLeftColor: color, borderLeftWidth: stroke, borderRightColor: color, borderRightWidth: stroke, width: size * 0.22, height: size * 0.22 }]} />
  </View>;

  if (name === 'lock') return <View style={[styles.base, shell]}>
    <View style={[styles.lockShackle, { borderColor: color, borderWidth: stroke, width: size * 0.48, height: size * 0.48, borderTopLeftRadius: size * 0.24, borderTopRightRadius: size * 0.24 }]} />
    <View style={[styles.lockBody, { backgroundColor: color, width: size * 0.74, height: size * 0.5, borderRadius: size * 0.1 }]} />
    <View style={[styles.lockKey, { backgroundColor: '#FFFFFF', width: stroke, height: size * 0.16, borderRadius: stroke }]} />
  </View>;

  if (name === 'qrScan') return <View style={[styles.base, shell]}>
    <View style={[styles.qrCorner, styles.qrTopLeft, { borderColor: color, borderWidth: stroke }]} />
    <View style={[styles.qrCorner, styles.qrTopRight, { borderColor: color, borderWidth: stroke }]} />
    <View style={[styles.qrCorner, styles.qrBottomLeft, { borderColor: color, borderWidth: stroke }]} />
    <View style={[styles.qrCorner, styles.qrBottomRight, { borderColor: color, borderWidth: stroke }]} />
    <View style={[styles.qrDot, { backgroundColor: color, width: size * 0.14, height: size * 0.14, left: size * 0.44, top: size * 0.44 }]} />
    <View style={[styles.qrDot, { backgroundColor: color, width: size * 0.12, height: size * 0.12, right: size * 0.13, bottom: size * 0.13 }]} />
  </View>;

  if (name === 'location') return <View style={[styles.base, shell]}>
    <View style={[styles.pinOuter, { borderColor: color, borderWidth: stroke, width: size * 0.64, height: size * 0.64, top: size * 0.02 }]} />
    <View style={[styles.pinInner, { borderColor: color, borderWidth: stroke, width: size * 0.19, height: size * 0.19, top: size * 0.24 }]} />
    <View style={[styles.pinTip, { borderBottomColor: color, borderBottomWidth: stroke, width: size * 0.27, height: size * 0.27, bottom: size * 0.03 }]} />
  </View>;

  const glyph = name === 'star' ? (filled ? '★' : '☆') : name === 'check' ? '✓' : '✦';
  return <Text style={{ color, fontSize: size * (name === 'check' ? 0.82 : 0.9), lineHeight: size, fontWeight: name === 'check' ? '700' : '500', textAlign: 'center', width: size, height: size }}>{glyph}</Text>;
}

const styles = StyleSheet.create({
  base: { position: 'relative' },
  roofLeft: { position: 'absolute', width: '52%', height: '52%', top: '8%', left: '3%', transform: [{ rotate: '45deg' }] },
  roofRight: { position: 'absolute', width: '52%', height: '52%', top: '8%', right: '3%', transform: [{ rotate: '-45deg' }] },
  house: { position: 'absolute', width: '66%', height: '53%', left: '17%', bottom: '3%', borderTopLeftRadius: 1, borderTopRightRadius: 1 },
  door: { position: 'absolute', width: '20%', height: '31%', left: '40%', bottom: '3%', borderTopLeftRadius: 4, borderTopRightRadius: 4 },
  calendarFrame: { position: 'absolute', width: '88%', height: '84%', left: '6%', bottom: '3%' },
  calendarRule: { position: 'absolute', width: '72%', left: '14%', top: '37%' },
  ring: { position: 'absolute', borderRadius: 2 },
  ringLeft: { left: '29%' }, ringRight: { right: '29%' },
  calendarCell: { position: 'absolute', borderRadius: 1 },
  calendarAccent: { position: 'absolute', right: 0, bottom: '1%' },
  personHead: { position: 'absolute', borderRadius: 99 },
  personShoulders: { position: 'absolute', borderTopLeftRadius: 99, borderTopRightRadius: 99 },
  smallHead: { position: 'absolute', borderRadius: 99 },
  smallShoulders: { position: 'absolute', width: '34%', height: '23%', borderTopLeftRadius: 99, borderTopRightRadius: 99 },
  profileHead: { position: 'absolute', alignSelf: 'center', borderRadius: 99 },
  profileBody: { position: 'absolute', alignSelf: 'center', borderTopLeftRadius: 99, borderTopRightRadius: 99 },
  mailFrame: { position: 'absolute', width: '90%', height: '66%', left: '5%', top: '17%' },
  mailFoldLeft: { position: 'absolute', left: '14%', top: '42%', transform: [{ rotate: '35deg' }] },
  mailFoldRight: { position: 'absolute', right: '14%', top: '42%', transform: [{ rotate: '-35deg' }] },
  bellBody: { position: 'absolute', alignSelf: 'center' },
  bellBase: { position: 'absolute', alignSelf: 'center' },
  bellClapper: { position: 'absolute', alignSelf: 'center' },
  searchLens: { position: 'absolute', borderRadius: 99 },
  searchHandle: { position: 'absolute', transform: [{ rotate: '48deg' }], borderRadius: 2 },
  bookmarkFrame: { position: 'absolute', left: '21%', top: '5%' },
  bookmarkNotch: { position: 'absolute', left: '39%', bottom: '5%', backgroundColor: 'transparent', transform: [{ rotate: '45deg' }], borderTopWidth: 0, borderRightWidth: 0 },
  pinOuter: { position: 'absolute', alignSelf: 'center', borderTopLeftRadius: 99, borderTopRightRadius: 99, borderBottomLeftRadius: 99, transform: [{ rotate: '45deg' }] },
  pinInner: { position: 'absolute', alignSelf: 'center', borderRadius: 99 },
  pinTip: { position: 'absolute', alignSelf: 'center', borderLeftWidth: 0, borderRightWidth: 0, borderTopWidth: 0, borderLeftColor: 'transparent', borderRightColor: 'transparent', borderStyle: 'solid', backgroundColor: 'transparent' },
  lockShackle: { position: 'absolute', top: '2%', alignSelf: 'center', borderBottomWidth: 0 },
  lockBody: { position: 'absolute', bottom: '4%', alignSelf: 'center' },
  lockKey: { position: 'absolute', bottom: '17%', alignSelf: 'center' },
  qrCorner: { position: 'absolute', width: '36%', height: '36%' },
  qrTopLeft: { top: '4%', left: '4%', borderRightWidth: 0, borderBottomWidth: 0 },
  qrTopRight: { top: '4%', right: '4%', borderLeftWidth: 0, borderBottomWidth: 0 },
  qrBottomLeft: { bottom: '4%', left: '4%', borderRightWidth: 0, borderTopWidth: 0 },
  qrBottomRight: { bottom: '4%', right: '4%', borderLeftWidth: 0, borderTopWidth: 0 },
  qrDot: { position: 'absolute' },
});
