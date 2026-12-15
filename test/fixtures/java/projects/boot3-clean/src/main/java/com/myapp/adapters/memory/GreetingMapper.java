package com.myapp.adapters.memory;

import com.myapp.core.Greeting;
import org.mapstruct.Mapper;
import org.mapstruct.factory.Mappers;

/** Maps between core greetings and persistence entities via MapStruct. */
@Mapper
public interface GreetingMapper {

    GreetingMapper INSTANCE = Mappers.getMapper(GreetingMapper.class);

    /**
     * Converts a domain greeting to an entity.
     *
     * @param greeting domain greeting
     * @return entity representation
     */
    GreetingEntity toEntity(Greeting greeting);

    /**
     * Converts an entity to a domain greeting.
     *
     * @param entity entity representation
     * @return domain greeting
     */
    Greeting toDomain(GreetingEntity entity);
}
