import { storefrontCustomerEmailFixtures } from "../src/storefront-customer-fixtures"
import { StorefrontCustomerEmail } from "../templates/storefront-customer"

export default function Preview() {
  return (
    <StorefrontCustomerEmail
      input={storefrontCustomerEmailFixtures.out_for_delivery}
    />
  )
}
