package com.myapp.adapters.memory;

import lombok.Builder;
import lombok.Value;

/** Persistence record for greetings, using Lombok. */
@Value
@Builder
public class GreetingEntity {

    String recipient;
    String message;
}
