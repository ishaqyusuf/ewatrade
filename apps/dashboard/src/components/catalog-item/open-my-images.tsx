"use client"

import { useTRPC } from "@/trpc/client"
import { Button } from "@ewatrade/ui"
import { useQuery } from "@tanstack/react-query"
import { useState } from "react"
import { CatalogPhotoGalleryDialog } from "./catalog-photo-gallery-dialog"

/** Opens My images from Catalog to upload and organise photos with no item. */
export function OpenMyImages({ storeId }: { storeId: string }) {
  const trpc = useTRPC()
  const [open, setOpen] = useState(false)
  const stores = useQuery({
    ...trpc.tenant.stores.queryOptions(),
    enabled: open,
  })
  return (
    <>
      <Button
        type="button"
        variant="outline"
        aria-label="My images"
        onClick={() => setOpen(true)}
      >
        My images
      </Button>
      <CatalogPhotoGalleryDialog
        open={open}
        onOpenChange={setOpen}
        storeId={storeId}
        stores={stores.data ?? []}
      />
    </>
  )
}
