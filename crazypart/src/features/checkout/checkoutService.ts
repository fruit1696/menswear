import { requireSupabase } from "@/api/supabaseClient";

export type CheckoutItemInput = {
    productId: string;
    quantity: number;
};

export type CheckoutSessionResponse = {
    orderId: string;
    orderNumber: string;
    razorpayOrderId: string;
    keyId: string;
    amountPaise: number;
    currency: string;
};

export type VerifyPaymentResponse = {
    success: boolean;
    orderId: string;
};

async function invokeApi<T>(path: string, options: { method?: string; body?: unknown } = {}): Promise<T> {
    const supabase = requireSupabase();
    const { data, error } = await supabase.functions.invoke(`api/${path}`, {
        method: (options.method as any) || "POST",
        body: options.body as any,
    });

    if (error) {
        if ((error as any).context?.json) {
            try {
                const json = await (error as any).context.json();
                if (json?.error?.message || json?.message) {
                    throw new Error(json.error?.message || json.message);
                }
            } catch (e: any) {
                if (e?.message && e !== error) throw e;
            }
        }
        throw new Error(error.message || "The payment service is currently unavailable.");
    }

    if (data?.error) {
        throw new Error(data.error.message || data.error);
    }

    return data as T;
}

function loadRazorpay(): Promise<void> {
    if ((window as any).Razorpay) return Promise.resolve();
    return new Promise<void>((resolve, reject) => {
        const script = document.createElement("script");
        script.src = "https://checkout.razorpay.com/v1/checkout.js";
        script.async = true;
        script.onload = () => resolve();
        script.onerror = () => reject(new Error("Unable to load the secure payment window."));
        document.head.appendChild(script);
    });
}

export async function createOrderAndPay({
    items,
    shippingAddress,
    billingAddress,
    customer,
}: {
    items: any[];
    shippingAddress: any;
    billingAddress?: any;
    customer: { name?: string; email?: string; phone?: string };
}): Promise<{ orderId: string; order_id: string; success: boolean }> {
    const checkoutItems: CheckoutItemInput[] = items.map((item) => ({
        productId: item.productId || item.product_id,
        quantity: item.quantity,
    }));

    // Step 1: Initiate checkout session on backend (authoritative prices & Razorpay order)
    const session = await invokeApi<CheckoutSessionResponse>("checkout", {
        method: "POST",
        body: {
            items: checkoutItems,
            shippingAddress,
            billingAddress: billingAddress || shippingAddress,
        },
    });

    // Step 2: Open Razorpay modal with returned dynamic keyId and authoritative total
    await loadRazorpay();

    return new Promise<{ orderId: string; order_id: string; success: boolean }>((resolve, reject) => {
        const razorpay = new (window as any).Razorpay({
            key: session.keyId,
            amount: session.amountPaise,
            currency: session.currency || "INR",
            order_id: session.razorpayOrderId,
            name: "Crazy Cutpiece",
            description: `Order ${session.orderNumber}`,
            prefill: customer,
            theme: { color: "#1E5E41" },
            modal: {
                ondismiss: () => reject(new Error("Payment was cancelled.")),
            },
            handler: async (response: {
                razorpay_order_id: string;
                razorpay_payment_id: string;
                razorpay_signature: string;
            }) => {
                try {
                    // Step 3: Verify HMAC signature and confirm payment on backend
                    const verification = await invokeApi<VerifyPaymentResponse>("payment/verify", {
                        method: "POST",
                        body: {
                            orderId: session.orderId,
                            razorpayOrderId: response.razorpay_order_id,
                            razorpayPaymentId: response.razorpay_payment_id,
                            razorpaySignature: response.razorpay_signature,
                        },
                    });

                    const resolvedOrderId = verification.orderId || session.orderId;
                    resolve({
                        orderId: resolvedOrderId,
                        order_id: resolvedOrderId,
                        success: true,
                    });
                } catch (verifyError) {
                    reject(verifyError);
                }
            },
        });

        razorpay.on("payment.failed", (response: any) =>
            reject(new Error(response.error?.description || "Payment failed."))
        );
        razorpay.open();
    });
}

