import axios from "axios";

function getBaseURL() {
    const configured = process.env.NEXT_PUBLIC_API_URL
    // Only honor a local backend. Vercel NEXT_PUBLIC_API_URL is baked into the
    // client bundle and currently points at a host that 404s without CORS.
    if (
        configured &&
        /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/i.test(configured)
    ) {
        return configured
    }
    return "/backend-api"
}

const axiosClient = axios.create({
    baseURL: getBaseURL()
})

axiosClient.interceptors.request.use((config) => {
    if (typeof window !== "undefined") {
        const token = localStorage.getItem("token")
        if (token) config.headers.Authorization = `Bearer ${token}`
    }
    return config
})

export default axiosClient
