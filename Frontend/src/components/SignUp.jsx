import React from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Eye, EyeOff } from 'lucide-react';
import { signupUser } from '../lib/authApi';

export default function SignUp() {
  const [showPassword, setShowPassword] = React.useState(false);
  const [name, setName] = React.useState('');
  const [email, setEmail] = React.useState('');
  const [password, setPassword] = React.useState('');
  const [error, setError] = React.useState('');
  const [loading, setLoading] = React.useState(false);
  const navigate = useNavigate();

  const handleSignUp = async (e) => {
    e.preventDefault();
    if (!name || !email || !password) {
      setError("Please fill all fields");
      return;
    }
    setError('');
    setLoading(true);

    try {
      const data = await signupUser({ name, email, password });
      localStorage.setItem('authToken', data.access_token);
      localStorage.setItem('userName', data.user?.name || name.trim());
      localStorage.setItem('userEmail', data.user?.email || email.trim());
      navigate('/dashboard');
    } catch (err) {
      setError(err.message || 'Unable to create account');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen w-full bg-[#070b19] flex items-center justify-center lg:p-0">
      <div className="w-full h-screen lg:h-auto lg:max-w-[1200px] lg:flex lg:bg-[#0a1535] lg:rounded-[32px] lg:shadow-[0_40px_100px_rgba(0,0,0,0.6)] lg:border lg:border-blue-900/20 lg:overflow-hidden m-0 lg:m-8">
        
        {/* Left Side: Branding/Image (Desktop Only) */}
        <div className="hidden lg:flex flex-1 relative bg-gradient-to-br from-blue-900/40 to-indigo-900/40 overflow-hidden group">
          <img 
            src="/assets/branding.png" 
            alt="AI Branding" 
            className="absolute inset-0 w-full h-full object-cover mix-blend-overlay opacity-80 group-hover:scale-105 transition-transform duration-1000"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#0a1535] via-transparent to-transparent"></div>
          
          <div className="relative z-10 p-16 flex flex-col justify-end h-full">
             <div className="bg-blue-600 w-16 h-1 rounded-full mb-8"></div>
             <h3 className="text-4xl font-bold text-white mb-4 leading-tight" style={{ fontFamily: "Georgia, serif" }}>
               Join the Future <br/> of Education
             </h3>
             <p className="text-blue-100/60 text-lg leading-relaxed max-w-sm">
               Unlock powerful insights into student emotions and engagement with our state-of-the-art AI platform.
             </p>
          </div>
          
          <div className="absolute top-1/4 left-1/4 w-96 h-96 bg-blue-500/10 rounded-full blur-[120px]"></div>
        </div>

        {/* Right Side: Sign Up Form */}
        <div className="flex-1 flex flex-col justify-start overflow-y-auto p-8 sm:p-10 lg:p-12 bg-[#0a1535]">
          <div className="mb-6 mt-4">
            <h2 className="text-4xl font-semibold text-white tracking-tight mb-2" style={{ fontFamily: "Georgia, serif" }}>Create Account</h2>
            <p className="text-blue-100/40 font-light">Start your journey with AI Emotion intelligence</p>
            {error && <p className="text-red-500 mt-2 text-sm bg-red-500/10 p-2 rounded-md border border-red-500/20">{error}</p>}
          </div>

          <form className="space-y-4" onSubmit={handleSignUp}>
            <div className="space-y-2">
              <label className="block text-sm font-medium text-blue-100/70 tracking-wide">Full Name</label>
              <input 
                type="text" 
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Enter your full name" 
                className="w-full px-5 py-4 bg-[#0d1b40] border border-blue-900/50 rounded-xl text-white placeholder-blue-400/30 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500 transition-all shadow-inner"
              />
            </div>

            <div className="space-y-2">
              <label className="block text-sm font-medium text-blue-100/70 tracking-wide">Email Address</label>
              <input 
                type="email" 
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="Enter your email" 
                className="w-full px-5 py-4 bg-[#0d1b40] border border-blue-900/50 rounded-xl text-white placeholder-blue-400/30 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500 transition-all shadow-inner"
              />
            </div>

            <div className="space-y-2">
              <label className="block text-sm font-medium text-blue-100/70 tracking-wide">Password</label>
              <div className="relative">
                <input 
                  type={showPassword ? "text" : "password"} 
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••" 
                  className="w-full px-5 py-4 bg-[#0d1b40] border border-blue-900/50 rounded-xl text-white placeholder-blue-400/30 focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-500 transition-all shadow-inner pr-12"
                />
                <button 
                  type="button" 
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-4 top-1/2 -translate-y-1/2 text-blue-400/40 hover:text-blue-300 transition-colors"
                >
                  {showPassword ? <EyeOff size={20} /> : <Eye size={20} />}
                </button>
              </div>
            </div>

            <div className="flex items-start space-x-3 py-2">
              <div className="flex items-center h-5">
                <input 
                  id="terms" 
                  type="checkbox" 
                  className="w-5 h-5 rounded bg-[#0d1b40] border-blue-900/50 text-blue-600 focus:ring-blue-500/30 transition-all cursor-pointer"
                />
              </div>
              <label htmlFor="terms" className="text-sm text-blue-100/50">
                I have read and agree to the <a href="#" className="text-blue-400 hover:underline">Terms and Conditions</a>
              </label>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full bg-[#3b82f6] hover:bg-blue-600 active:scale-[0.98] disabled:opacity-60 disabled:cursor-not-allowed text-white font-semibold py-4 rounded-xl transition-all mt-4 shadow-[0_15px_30px_rgba(59,130,246,0.3)]"
            >
              {loading ? 'Creating Account...' : 'Sign Up'}
            </button>
          </form>

          <div className="mt-6 text-center text-sm text-blue-100/50">
            Already have an account? <Link to="/login" className="text-blue-400 font-semibold hover:underline decoration-blue-500/30">Login now</Link>
          </div>
        </div>
      </div>
    </div>
  );
}
