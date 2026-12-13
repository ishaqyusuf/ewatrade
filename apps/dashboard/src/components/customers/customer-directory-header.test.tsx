import { expect, test } from "bun:test"
import { renderToStaticMarkup } from "react-dom/server"
import { CustomerDirectoryHeader } from "../dashboard/customer-directory-header"

function header(canSeeBalances: boolean, canWrite = true) {
  return renderToStaticMarkup(
    <CustomerDirectoryHeader
      query=""
      filter="ahead"
      canSeeBalances={canSeeBalances}
      onSearch={() => {}}
      onFilterChange={() => {}}
      onAddCustomer={canWrite ? () => {} : undefined}
    />,
  )
}

test("customer creation stays visible without balance access", () => {
  const markup = header(false)
  expect(markup).toContain("Add customer")
  expect(markup).not.toContain("Owe you")
  expect(markup).not.toContain("Paid ahead")
})

test("balance filters reflect the selected directory filter", () => {
  const markup = header(true)
  expect(markup).toContain("Owe you")
  expect(markup).toMatch(/aria-pressed="true"[^>]*>Paid ahead</)
})

test("read-only staff keep search without a create action", () => {
  const markup = header(false, false)
  expect(markup).toContain("Search name, phone or email")
  expect(markup).not.toContain("Add customer")
})
