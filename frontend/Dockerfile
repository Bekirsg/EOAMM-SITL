FROM node:20-alpine

LABEL maintainer="EOAMM Team <eoamm@robotics.dev>"
LABEL description="EOAMM-SITL React Dashboard"

WORKDIR /app

# Install dependencies first (Docker cache layer)
COPY package*.json ./
RUN npm install

# Copy source
COPY . .

EXPOSE 3000

CMD ["npm", "run", "dev", "--", "--host", "0.0.0.0", "--port", "3000"]