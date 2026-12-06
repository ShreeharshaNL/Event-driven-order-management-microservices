package com.shreeharsha.nexuscommon.state;

import java.util.EnumMap;
import java.util.EnumSet;
import java.util.Map;
import java.util.Set;

public enum OrderStatus {
    CREATED,
    INVENTORY_RESERVED,
    INVENTORY_FAILED,
    PAYMENT_PENDING,
    PAYMENT_COMPLETED,
    PAYMENT_FAILED,
    COMPLETED,
    CANCELLED;

    private static final Map<OrderStatus, Set<OrderStatus>> ALLOWED = new EnumMap<>(OrderStatus.class);

    static {
        ALLOWED.put(CREATED, EnumSet.of(INVENTORY_RESERVED, INVENTORY_FAILED, CANCELLED));
        ALLOWED.put(INVENTORY_RESERVED, EnumSet.of(PAYMENT_PENDING, PAYMENT_COMPLETED, PAYMENT_FAILED, CANCELLED));
        ALLOWED.put(PAYMENT_PENDING, EnumSet.of(PAYMENT_COMPLETED, PAYMENT_FAILED, CANCELLED));
        ALLOWED.put(PAYMENT_COMPLETED, EnumSet.of(COMPLETED));
        ALLOWED.put(PAYMENT_FAILED, EnumSet.of(CANCELLED));
        ALLOWED.put(INVENTORY_FAILED, EnumSet.noneOf(OrderStatus.class));
        ALLOWED.put(COMPLETED, EnumSet.noneOf(OrderStatus.class));
        ALLOWED.put(CANCELLED, EnumSet.noneOf(OrderStatus.class));
    }

    public boolean canTransitionTo(OrderStatus next) {
        if (next == null) return false;
        if (this == next) return true;
        return ALLOWED.getOrDefault(this, EnumSet.noneOf(OrderStatus.class)).contains(next);
    }

    public static OrderStatus transitionOrThrow(OrderStatus current, OrderStatus next) {
        if (current == null || !current.canTransitionTo(next)) {
            throw new IllegalStateException("Invalid order state transition: " + current + " -> " + next);
        }
        return next;
    }
}
