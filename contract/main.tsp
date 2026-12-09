import "@typespec/http";

using TypeSpec.Http;

@service(#{ title: "Online Store API" })
namespace OnlineStoreApi;

// ─── Data models ─────────────────────────────────────────────────────────────
// Identifiers are strings toward the client even if the database uses numbers;
// money is integer RUB; createdAt is UTC ISO 8601.

model Money {
  amount: int32;
  currency: "RUB";
}

model HealthResponse {
  status: "ok";
}

model Category {
  id: string;
  slug: string;
  name: string;
}

model Product {
  id: string;
  slug: string;
  name: string;
  description: string;
  price: Money;
  categoryId: string;
  imageUrl?: string;
  available: boolean;
}

model PageMeta {
  page: int32;
  perPage: int32;
  total: int32;
  totalPages: int32;
}

model ProductPage {
  items: Product[];
  meta: PageMeta;
}

model Promo {
  id: string;
  title: string;
  text: string;
  product: Product;
}

model User {
  id: string;
  email: string;
}

model Credentials {
  @format("email")
  email: string;
  @minLength(6)
  password: string;
}

model CartItem {
  productId: string;
  @minValue(1)
  @maxValue(99)
  quantity: int32;
}

model ShippingDetails {
  method: string;
  recipientName: string;
  phone: string;
  address?: string;
}

model OrderItem {
  productId: string;
  productName: string;
  priceAtPurchase: Money;
  quantity: int32;
}

model Order {
  id: string;
  status: "paid";
  items: OrderItem[];
  shipping: ShippingDetails;
  total: Money;
  createdAt: utcDateTime;
}

// ─── Problem Details (RFC 9457) ──────────────────────────────────────────────
// The `type` values are the closed dictionary the frontend keys user-facing
// text on: a new case starts with a contract edit, not a code change. The
// frontend matches by the last URI segment, so the literal must be exact.

model ProblemFields {
  title: string;
  detail?: string;
}

@error
model ValidationErrorProblem {
  @statusCode statusCode: 400;
  status: 400;
  type: "/problems/validation-error";
  ...ProblemFields;
}

@error
model EmailTakenProblem {
  @statusCode statusCode: 409;
  status: 409;
  type: "/problems/email-taken";
  ...ProblemFields;
}

@error
model InvalidCredentialsProblem {
  @statusCode statusCode: 401;
  status: 401;
  type: "/problems/invalid-credentials";
  ...ProblemFields;
}

@error
model UnauthorizedProblem {
  @statusCode statusCode: 401;
  status: 401;
  type: "/problems/unauthorized";
  ...ProblemFields;
}

@error
model NotFoundProblem {
  @statusCode statusCode: 404;
  status: 404;
  type: "/problems/not-found";
  ...ProblemFields;
}

@error
model AddressRequiredProblem {
  @statusCode statusCode: 400;
  status: 400;
  type: "/problems/address-required";
  ...ProblemFields;
}

@error
model UnavailableItemsProblem {
  @statusCode statusCode: 400;
  status: 400;
  type: "/problems/unavailable-items";
  ...ProblemFields;
  unavailableProductIds: string[];
}

@error
model InternalErrorProblem {
  @statusCode statusCode: 500;
  status: 500;
  type: "/problems/internal-error";
  ...ProblemFields;
}

// ─── Operations ──────────────────────────────────────────────────────────────

@route("/api/health")
interface Health {
  @get health(): HealthResponse;
}

@route("/api/users")
interface Users {
  // Registration opens a session; the default status for a @post union is
  // 200, so 201 must be stated explicitly
  @post signup(@body body: Credentials): { @statusCode statusCode: 201; ...User }
    | EmailTakenProblem | ValidationErrorProblem;
}

@route("/api/session")
interface Session {
  @post login(@body body: Credentials): User | InvalidCredentialsProblem
    | ValidationErrorProblem;
  @delete logout(): NoContentResponse;
}

@route("/api/me")
interface Me {
  @get me(): User | UnauthorizedProblem;
}

@route("/api/categories")
interface Categories {
  @get list(): Category[];
}

@route("/api/promos")
interface Promos {
  @get list(): Promo[];
}

@route("/api/products")
interface Products {
  @get list(
    @query category?: string,
    @query q?: string,
    @query priceMin?: int32,
    @query priceMax?: int32,
    @query available?: boolean,
    @query @minValue(1) page?: int32 = 1,
    @query @minValue(1) @maxValue(48) perPage?: int32 = 6,
  ): ProductPage | ValidationErrorProblem;
}

@route("/api/products/{productId}")
interface ProductById {
  @get get(@path productId: string): Product | NotFoundProblem;
}

model CreateOrderRequest {
  @minItems(1)
  items: CartItem[];
  shipping: ShippingDetails;
}

@route("/api/orders")
interface Orders {
  @post create(@body body: CreateOrderRequest): { @statusCode statusCode: 201; ...Order }
    | UnauthorizedProblem | ValidationErrorProblem | AddressRequiredProblem
    | UnavailableItemsProblem;
  @get list(): Order[] | UnauthorizedProblem;
}

@route("/api/orders/{orderId}")
interface OrderById {
  @get get(@path orderId: string): Order | NotFoundProblem;
}
