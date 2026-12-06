FROM maven:3.9-eclipse-temurin-17 AS builder
WORKDIR /workspace
COPY pom.xml .
COPY nexus-common nexus-common
COPY api-gateway/pom.xml api-gateway/pom.xml
COPY order-service/pom.xml order-service/pom.xml
COPY inventory-service/pom.xml inventory-service/pom.xml
COPY payment-service payment-service
COPY notification-service/pom.xml notification-service/pom.xml
RUN mvn -B package -pl nexus-common,payment-service -am -DskipTests

FROM eclipse-temurin:17-jre-alpine
VOLUME /tmp
COPY --from=builder /workspace/payment-service/target/*.jar app.jar
ENTRYPOINT ["java","-jar","/app.jar"]
