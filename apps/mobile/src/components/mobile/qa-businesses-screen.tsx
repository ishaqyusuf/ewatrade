import { View } from "@/components/ui/view"
import { useQaAccelerator } from "@/hooks/use-qa-accelerator"
import { noteFloatingScroll } from "@/lib/floating-scroll-fade"
import {
  filterQaProfiles,
  groupQaProfiles,
  qaBusinessNameIdentifiers,
} from "@ewatrade/utils/qa-profiles"
import { useEffect, useMemo, useState } from "react"
import { FlatList, Keyboard } from "react-native"
import { BottomSearchFooter } from "./bottom-search-footer"
import {
  QaAccountSheet,
  QaBusinessRow,
  QaDomainIntro,
  QaProfilesEmpty,
  qaProfilesState,
} from "./qa-account-chooser"

/** Search narrows the business directory, never its totals or sign-in choices. */
export function QaBusinessesScreen({ onClose }: { onClose: () => void }) {
  const qa = useQaAccelerator()
  const [search, setSearch] = useState("")
  const [footerHeight, setFooterHeight] = useState(140)
  const groups = useMemo(() => groupQaProfiles(qa.profiles), [qa.profiles])
  const [businessId, setBusinessId] = useState<string | null>(null)
  const identifiers = useMemo(
    () => qaBusinessNameIdentifiers(groups.map((group) => group.business)),
    [groups],
  )
  const businesses = useMemo(() => {
    const text = search.trim()
    if (!text) return groups
    const matches = new Set(
      filterQaProfiles(qa.profiles, text).map((profile) => profile.business.id),
    )
    const id = text.replace(/^#/, "").toLowerCase()
    return groups.filter(
      (group) =>
        matches.has(group.business.id) ||
        (id && group.business.id.toLowerCase().endsWith(id)),
    )
  }, [search, groups, qa.profiles])
  const selected = groups.find((group) => group.business.id === businessId)
  useEffect(() => {
    if (!selected || qa.profileError) setBusinessId(null)
  }, [selected, qa.profileError])

  // Auth owns navigation after selection (dismiss sign-in screens, then Home).
  // Popping this route on token change races that redirect and can blank the stack.
  const authorized = qa.capabilityAvailable && !!qa.authorization
  useEffect(() => {
    if (!authorized) onClose()
  }, [authorized, onClose])
  if (!qa.authorization) return null

  const state = qaProfilesState(qa)
  return (
    <View className="flex-1">
      <FlatList
        contentContainerStyle={{
          flexGrow: 1,
          paddingBottom: footerHeight + 24,
        }}
        data={state ? [] : businesses}
        keyboardDismissMode="interactive"
        keyboardShouldPersistTaps="handled"
        keyExtractor={(group) => group.business.id}
        onScroll={noteFloatingScroll}
        scrollEventThrottle={16}
        showsVerticalScrollIndicator={false}
        ListEmptyComponent={
          <View className="px-5">{state ?? <QaProfilesEmpty qa={qa} />}</View>
        }
        ListHeaderComponent={
          <QaDomainIntro
            qaDomain={qa.authorization.qaDomain}
            onLeave={onClose}
          />
        }
        renderItem={({ item }) => (
          <QaBusinessRow
            identifier={
              identifiers.get(item.business.id) ??
              item.business.id.slice(-6).toUpperCase()
            }
            profiles={item.profiles}
            disabled={qa.isSelecting}
            onPress={() => {
              Keyboard.dismiss()
              setBusinessId(item.business.id)
            }}
          />
        )}
      />
      {selected && !state ? (
        <QaAccountSheet
          key={selected.business.id}
          profiles={selected.profiles}
          qa={qa}
          onClose={() => setBusinessId(null)}
        />
      ) : null}
      <BottomSearchFooter
        accessibilityLabel="Search QA businesses"
        alwaysShowSearch
        label="Search businesses"
        localSearch
        maxLength={160}
        onChangeText={setSearch}
        onHeightChange={setFooterHeight}
        placeholder="Search businesses or people"
        totalCount={groups.length}
        value={search}
      />
    </View>
  )
}
