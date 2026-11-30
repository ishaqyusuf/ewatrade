import { storefrontCustomerEmailFixtures } from "../src/storefront-customer-fixtures"
import { StorefrontCustomerEmail } from "../templates/storefront-customer"

export default function Preview() {
  return (
    <StorefrontCustomerEmail
      input={storefrontCustomerEmailFixtures.request_received}
    />
  )
}
