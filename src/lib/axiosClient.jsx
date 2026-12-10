import axios from "axios";

const axiosClient = axios.create({
    // Same-origin proxy avoids the browser hitting Traefik's self-signed cert.
    // Override with NEXT_PUBLIC_API_URL (e.g. http://localhost:5000/api) for local backend.
    baseURL: process.env.NEXT_PUBLIC_API_URL || "/backend-api"
})

axiosClient.interceptors.request.use((config) => {
    if (typeof window !== "undefined") {
        const token = localStorage.getItem("token")
        if (token) config.headers.Authorization = `Bearer ${token}`
    }
    return config
})

export default axiosClient
