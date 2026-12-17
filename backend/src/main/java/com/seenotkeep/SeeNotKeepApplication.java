package com.seenotkeep;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.boot.context.properties.ConfigurationPropertiesScan;

@SpringBootApplication
@ConfigurationPropertiesScan
public class SeeNotKeepApplication {

    public static void main(String[] args) {
        SpringApplication.run(SeeNotKeepApplication.class, args);
    }
}
