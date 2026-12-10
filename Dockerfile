FROM node:22-alpine AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY . .
ARG VITE_SUPABASE_URL
ARG VITE_SUPABASE_PUBLISHABLE_KEY
ARG VITE_SUPABASE_ANON_KEY
ENV VITE_SUPABASE_URL=$VITE_SUPABASE_URL \
    VITE_SUPABASE_PUBLISHABLE_KEY=$VITE_SUPABASE_PUBLISHABLE_KEY \
    VITE_SUPABASE_ANON_KEY=$VITE_SUPABASE_ANON_KEY
RUN npm run build

FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
RUN npm install --global vite@8
COPY --from=build /app/dist ./dist
EXPOSE 5173
HEALTHCHECK --interval=20s --timeout=3s --start-period=10s CMD wget -qO- http://127.0.0.1:5173/ >/dev/null || exit 1
CMD ["vite", "preview", "--host", "0.0.0.0", "--port", "5173"]
