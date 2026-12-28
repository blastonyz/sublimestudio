export type Product = {
  id: string
  name: string
  category: "remera" | "perfume"
  description: string
  price: number
  image_url: string
  active: boolean
}
export type Service = Pick<Product, "id" | "name" | "price" | "active"> & { duration: number }
export type Barber = { id: string; name: string; active: boolean; is_primary: boolean; notification_email?: string | null }
export type Client = { id: string; name: string; email: string; whatsapp: string }
export type Day = { id: string; date: string; opens: string; closes: string; closed: boolean }
export type Booking = {
  id: string
  service_id: string
  barber_id: string | null
  former_barber_name?: string | null
  client_id: string
  name: string
  email: string
  whatsapp: string
  date: string
  time: string
  status: "confirmed" | "cancelled"
  duration: number
}
