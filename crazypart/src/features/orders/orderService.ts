import { requireSupabase } from "@/api/supabaseClient";

export async function listMyOrders(userId: string) {
    const client = requireSupabase();

    // Prefer custom Edge Function API endpoint (/api/orders)
    try {
        const { data, error } = await client.functions.invoke("api/orders", {
            method: "GET",
        });
        if (!error && data?.orders) {
            const orders = data.orders;
            if (!orders.length) return [];
            // If items already populated by backend
            if (orders.every((o: any) => Array.isArray(o.items))) {
                return orders;
            }
            // Populate items from order_items
            const { data: items } = await client
                .from("order_items")
                .select("*")
                .in("order_id", orders.map((o: any) => o.id));
            const itemsByOrder = new Map();
            for (const item of items ?? []) {
                itemsByOrder.set(item.order_id, [...(itemsByOrder.get(item.order_id) ?? []), item]);
            }
            return orders.map((o: any) => ({ ...o, items: o.items ?? itemsByOrder.get(o.id) ?? [] }));
        }
    } catch {
        // Fall back to direct query below
    }

    const { data: orders, error: orderError } = await client
        .from("orders")
        .select("*")
        .eq("user_id", userId)
        .order("created_at", { ascending: false });

    if (orderError) throw orderError;
    if (!orders?.length) return [];

    const { data: items, error: itemError } = await client
        .from("order_items")
        .select("*")
        .in("order_id", orders.map((order) => order.id));

    if (itemError) throw itemError;
    const itemsByOrder = new Map();
    for (const item of items ?? []) {
        itemsByOrder.set(item.order_id, [...(itemsByOrder.get(item.order_id) ?? []), item]);
    }
    return orders.map((order) => ({ ...order, items: itemsByOrder.get(order.id) ?? [] }));
}

export async function getMyOrder(userId: string, orderId: string) {
    const client = requireSupabase();

    // Prefer custom Edge Function API endpoint (/api/orders/:id)
    try {
        const { data, error } = await client.functions.invoke(`api/orders/${orderId}`, {
            method: "GET",
        });
        if (!error && data?.order) {
            return data.order;
        }
    } catch {
        // Fall back to direct query below
    }

    const { data: order, error } = await client
        .from("orders")
        .select("*")
        .eq("id", orderId)
        .eq("user_id", userId)
        .maybeSingle();

    if (error) throw error;
    if (!order) return null;

    const { data: items, error: itemError } = await client
        .from("order_items")
        .select("*")
        .eq("order_id", orderId);

    if (itemError) throw itemError;
    return { ...order, items: items ?? [] };
}

