import React, { useEffect, useRef, useState } from 'react';
import {
  Animated, Easing, Modal, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View,
} from 'react-native';
import { colors, radius, spacing } from '../theme';
import Icon from './Icon';
import type { Option } from '../utils/catalog';

type Props = {
  visible: boolean;
  title: string;
  options: Option[];
  selected: string;
  onSelect: (value: string) => void;
  onClose: () => void;
};

// Bottom sheet that slides up over a fading backdrop.
export default function PickerModal({ visible, title, options, selected, onSelect, onClose }: Props) {
  const { height } = useWindowDimensions();
  const [mounted, setMounted] = useState(visible);
  const anim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (visible) {
      setMounted(true);
      Animated.timing(anim, {
        toValue: 1,
        duration: 260,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }).start();
    } else {
      Animated.timing(anim, {
        toValue: 0,
        duration: 200,
        easing: Easing.in(Easing.cubic),
        useNativeDriver: true,
      }).start(({ finished }) => {
        if (finished) setMounted(false);
      });
    }
  }, [visible, anim]);

  if (!mounted) return null;

  return (
    <Modal visible transparent animationType="none" onRequestClose={onClose}>
      <View style={styles.root}>
        <Animated.View style={[StyleSheet.absoluteFill, styles.backdrop, { opacity: anim }]}>
          <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
        </Animated.View>

        <Animated.View
          style={[
            styles.sheet,
            { transform: [{ translateY: anim.interpolate({ inputRange: [0, 1], outputRange: [height * 0.7, 0] }) }] },
          ]}
        >
          <View style={styles.grabber} />
          <Text style={styles.title}>{title}</Text>
          <ScrollView style={styles.list} showsVerticalScrollIndicator={false}>
            {options.length === 0 ? (
              <Text style={styles.empty}>No options available.</Text>
            ) : (
              options.map((item) => {
                const isSelected = item.value === selected;
                return (
                  <Pressable
                    key={item.value}
                    style={({ pressed }) => [
                      styles.item,
                      isSelected && styles.itemSelected,
                      pressed && !isSelected && styles.itemPressed,
                    ]}
                    onPress={() => onSelect(item.value)}
                  >
                    <Text style={[styles.itemText, isSelected && styles.itemTextSelected]}>{item.label}</Text>
                    {isSelected && <Icon name="check" size={17} color={colors.primary} />}
                  </Pressable>
                );
              })
            )}
          </ScrollView>
        </Animated.View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, justifyContent: 'flex-end' },
  backdrop: { backgroundColor: 'rgba(23,32,51,0.5)' },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.xl,
    paddingTop: spacing.sm,
    maxHeight: '70%',
  },
  grabber: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.border,
    marginBottom: spacing.md,
  },
  title: { color: colors.primary, fontSize: 17, fontWeight: '700', marginBottom: spacing.md },
  list: { flexGrow: 0 },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 14,
    paddingHorizontal: spacing.md,
    borderRadius: radius.button - 2,
  },
  itemSelected: { backgroundColor: colors.primaryTint },
  itemPressed: { backgroundColor: colors.background },
  itemText: { color: colors.text, fontSize: 15, flex: 1 },
  itemTextSelected: { color: colors.primary, fontWeight: '700' },
  check: { color: colors.primary, fontSize: 16, fontWeight: '700', marginLeft: spacing.sm },
  empty: { color: colors.textMuted, fontSize: 13, textAlign: 'center', paddingVertical: spacing.lg },
});
