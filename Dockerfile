FROM node:18-slim
WORKDIR /app
# We copy package.json first to install dependencies
COPY package.json ./
RUN npm install
# Then we copy everything else
COPY . .
EXPOSE 3000
CMD ["node", "index.js"]