package com.shreeharsha.nexuscommon.event;

public final class SagaTopics {
    private SagaTopics() {}

    public static final String ORDERS_CREATED = "orders.created";
    public static final String INVENTORY_RESERVED = "inventory.reserved";
    public static final String INVENTORY_FAILED = "inventory.failed";
    public static final String INVENTORY_COMPENSATED = "inventory.compensated";
    public static final String PAYMENTS_COMPLETED = "payments.completed";
    public static final String PAYMENTS_FAILED = "payments.failed";

    public static final String ORDERS_CREATED_DLT = ORDERS_CREATED + ".DLT";
    public static final String INVENTORY_RESERVED_DLT = INVENTORY_RESERVED + ".DLT";
    public static final String PAYMENTS_FAILED_DLT = PAYMENTS_FAILED + ".DLT";
}
