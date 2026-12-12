"use client"

import { SearchFilter } from "@/components/search-filter"
import { useCatalogItemParams } from "@/hooks/use-catalog-item-params"
import {
  DropdownMenuCheckboxItem,
  DropdownMenuGroup,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
} from "@ewatrade/ui"

const shortcuts = [
  { label: "All", kind: null, status: null },
  { label: "Goods", kind: "product", status: null },
  { label: "Services", kind: "service", status: null },
  { label: "Archived", kind: null, status: "archived" },
] as const

export function CatalogFilters() {
  const { catalogKind, catalogStatus, setParams } = useCatalogItemParams()
  return (
    <fieldset className="flex min-w-0 flex-wrap gap-x-4">
      <legend className="sr-only">Catalog filters</legend>
      {shortcuts.map(({ label, kind, status }) => (
        <button
          key={label}
          type="button"
          aria-pressed={catalogKind === kind && catalogStatus === status}
          onClick={() =>
            void setParams({ catalogKind: kind, catalogStatus: status })
          }
          className="min-h-11 border-b-2 border-transparent text-[15px] font-semibold text-muted-foreground hover:text-foreground aria-pressed:border-primary aria-pressed:text-primary"
        >
          {label}
        </button>
      ))}
    </fieldset>
  )
}

export function CatalogSearchFilter() {
  const { catalogKind, catalogQuery, catalogStatus, setParams } =
    useCatalogItemParams()
  const kinds = [
    { id: "product", label: "Goods" },
    { id: "service", label: "Services" },
  ] as const
  const statuses = [
    { id: "active", label: "Active" },
    { id: "draft", label: "Draft" },
    { id: "archived", label: "Archived" },
  ] as const
  function clear() {
    void setParams({
      catalogQuery: null,
      catalogKind: null,
      catalogStatus: null,
    })
  }
  return (
    <SearchFilter
      mobileFilters={{
        groups: [
          {
            id: "kind",
            label: "Item type",
            allLabel: "All types",
            options: kinds.map((item) => ({
              value: item.id,
              label: item.label,
            })),
          },
          {
            id: "status",
            label: "Status",
            allLabel: "All statuses",
            options: statuses.map((item) => ({
              value: item.id,
              label: item.label,
            })),
          },
        ],
        values: {
          kind: catalogKind ? [catalogKind] : [],
          status: catalogStatus ? [catalogStatus] : [],
        },
        onApply: (draft) =>
          setParams({
            catalogKind:
              kinds.find((item) => item.id === draft.kind?.[0])?.id ?? null,
            catalogStatus:
              statuses.find((item) => item.id === draft.status?.[0])?.id ??
              null,
          }),
      }}
      placeholder="Search catalog"
      value={catalogQuery}
      onSearch={(value) => void setParams({ catalogQuery: value || null })}
      onClear={clear}
      filters={[
        ...(catalogKind
          ? [
              {
                id: "kind",
                label: catalogKind === "product" ? "Goods" : "Services",
                onRemove: () => void setParams({ catalogKind: null }),
              },
            ]
          : []),
        ...(catalogStatus
          ? [
              {
                id: "status",
                label:
                  statuses.find((status) => status.id === catalogStatus)
                    ?.label ?? catalogStatus,
                onRemove: () => void setParams({ catalogStatus: null }),
              },
            ]
          : []),
      ]}
    >
      <DropdownMenuGroup>
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>Item type</DropdownMenuSubTrigger>
          <DropdownMenuSubContent
            appearance="dashboard"
            className="min-w-40 max-w-[calc(100vw-32px)] bg-popover p-0 shadow-md before:hidden"
            sideOffset={14}
            alignOffset={-4}
          >
            {kinds.map((kind) => (
              <DropdownMenuCheckboxItem
                key={kind.id}
                checked={catalogKind === kind.id}
                closeOnClick={false}
                onCheckedChange={(checked) =>
                  void setParams({ catalogKind: checked ? kind.id : null })
                }
              >
                {kind.label}
              </DropdownMenuCheckboxItem>
            ))}
          </DropdownMenuSubContent>
        </DropdownMenuSub>
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>Status</DropdownMenuSubTrigger>
          <DropdownMenuSubContent
            appearance="dashboard"
            sideOffset={14}
            alignOffset={-4}
          >
            {statuses.map((status) => (
              <DropdownMenuCheckboxItem
                key={status.id}
                checked={catalogStatus === status.id}
                closeOnClick={false}
                onCheckedChange={(checked) =>
                  void setParams({ catalogStatus: checked ? status.id : null })
                }
              >
                {status.label}
              </DropdownMenuCheckboxItem>
            ))}
          </DropdownMenuSubContent>
        </DropdownMenuSub>
      </DropdownMenuGroup>
    </SearchFilter>
  )
}
