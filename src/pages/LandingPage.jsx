import React, { useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Link } from "react-router-dom";
import { Link as ScrollLink } from "react-scroll";
import Logo from "../assets/QueenAritCircleLogo.webp";
import glow from "../assets/inner glow.webp";
import mobileglow from "../assets/inner glow mobile.webp";

import "./LandingPage.css";
import Offer from "../components/Offer";
import About from "../components/About";
import Events from "../components/Events";
import TestimonialCarousel from "../components/TestimonialCarousel";
import FAQ from "../components/FAQ";
import Footer from "../components/Footer";
import RegularHero from "../components/RegularHero";
import HackathonHero from "../components/HackathonHero";

export default function LandingPage() {
  const [isOpen, setIsOpen] = useState(false);

  const sectionIdFor = (label) => {
    switch (label) {
      case "About":
        return "about-section";
      case "Mentorship":
        return "offer-section";
      case "Programmes":
        return "events-section";
      case "Testimonials":
        return "testimonials";
      case "FAQ":
        return "faq";
      default:
        return "";
    }
  };

  return (
    <>
      <div className="antialiased relative w-full mobile:max-lg:pb-36 xl:pb-24 lg:max-xl:h-[700px] bg-[#0E0E0E] inter">
        {/* Glow Background*/}
        <div
          className="absolute mobile:max-lg:hidden inset-0 w-full xl:h-[965px] bg-no-repeat bg-center bg-cover pointer-events-none"
          style={{ backgroundImage: `url(${glow})` }}
        />
        <div
          className="absolute inset-0 w-full mt-32 lg:hidden bg-no-repeat bg-center bg-cover pointer-events-none"
          style={{ backgroundImage: `url(${mobileglow})` }}
        />

        {/* Bottom Gradient Overlay */}
        <div className="absolute bottom-0 left-0 w-full h-[35px] bg-gradient-to-t from-[#0E0E0E] to-transparent z-10" />

        {/* Header */}
        <header className="bg-[#0e0e0e] lg:bg-transparent text-[#BBBABA] pt-3 px-5 md:px-10 relative z-50">
          <div className="flex justify-between items-center mb-8">
            <Link to="/">
              <img className="h-16" src={Logo} alt="logo" />
            </Link>

            <button
              onClick={() => setIsOpen(!isOpen)}
              className="lg:hidden text-2xl focus:outline-none"
            >
              {isOpen ? (
                <i className="fa-solid fa-x"></i>
              ) : (
                <i className="fa-solid fa-bars"></i>
              )}
            </button>

            {/* Desktop Menu */}
            <div className="hidden lg:flex gap-7 xl:gap-10 text-sm lg:text-[15px] xl:text-[19px] items-center tracking-wide">
              {["About", "Mentorship", "Testimonials", "Programmes", "FAQ"].map(
                (item, idx) => (
                  <p
                    key={idx}
                    className="relative cursor-pointer text-[#BBBABA] group hover:text-white transition"
                  >
                    <ScrollLink
                      to={sectionIdFor(item)}
                      smooth={true}
                      duration={600}
                      spy={true}
                      offset={0}
                      className="inline-block"
                    >
                      {item}
                    </ScrollLink>
                    <span className="absolute left-0 -bottom-1 w-0 h-[2px] bg-[#fc4f7b] transition-all duration-300 group-hover:w-full"></span>
                  </p>
                ),
              )}
              {/* <p className="relative cursor-pointer text-[#BBBABA] group hover:text-white transition">
                <Link to="/game-centre" className="inline-flex items-center gap-2">
                  Game Centre
                  <span className="rounded-full bg-[#fc4f7b] px-2 py-[1px] text-[10px] font-semibold uppercase tracking-wider text-white">New</span>
                </Link>
                <span className="absolute left-0 -bottom-1 w-0 h-[2px] bg-[#fc4f7b] transition-all duration-300 group-hover:w-full"></span>
              </p> */}

              <p
                className="relative cursor-not-allowed text-[#777777] opacity-50"
                aria-disabled="true"
                title="Coming soon"
              >
                <span className="inline-flex items-center gap-2">
                  Game Centre
                  <span className="rounded-full bg-[#fc4f7b] px-2 py-[1px] text-[10px] font-semibold uppercase tracking-wider text-white">
                    New
                  </span>
                </span>
              </p>

              <button
                onClick={() =>
                  (window.location.href =
                    "https://queenaritcircle.substack.com")
                }
                className="bg-[#fc4f7b] hover:shadow-[0_0_7px_#FF4F76] cursor-pointer hoverEffect transition text-white xl:text-[20px] flex justify-center tracking-wide py-2 xl:pt-3 xl:pb-4 px-7 rounded-full font-semibold hover:opacity-90"
              >
                Join it’s Free
              </button>
            </div>
          </div>

          {/* Mobile Dropdown */}
          <AnimatePresence>
            {isOpen && (
              <motion.div
                key="mobile-menu"
                initial={{ opacity: 0, y: -20 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -20 }}
                transition={{ duration: 0.35, ease: [0.25, 1, 0.5, 1] }}
                className="lg:hidden absolute left-0 w-full bg-[#0e0e0e] shadow-lg z-40"
                style={{ willChange: "transform, opacity" }}
              >
                <div className="flex flex-col gap-5 text-[20px] text-center py-6 tracking-wide">
                  {[
                    { name: "About", target: "about-section" },
                    { name: "Mentorship", target: "offer-section" },
                    { name: "Testimonials", target: "testimonials" },
                    { name: "Programmes", target: "events-section" },
                    { name: "FAQ", target: "faq" },
                  ].map((link, idx) => (
                    <ScrollLink
                      key={idx}
                      to={link.target}
                      smooth={true}
                      duration={600}
                      spy={true}
                      offset={0}
                      onClick={() => setIsOpen(false)}
                    >
                      <p className="hover:cursor-pointer">{link.name}</p>
                    </ScrollLink>
                  ))}

                  {/* <Link
                    to="/game-centre"
                    onClick={() => setIsOpen(false)}
                    className="hover:cursor-pointer"
                  >
                    Game Centre{" "}
                    <span className="ml-1 rounded-full bg-[#fc4f7b] px-2 py-[1px] align-middle text-[11px] font-semibold uppercase tracking-wider text-white">
                      New
                    </span>
                  </Link> */}

                  <div
                    className="cursor-not-allowed text-[#777777] opacity-50"
                    aria-disabled="true"
                    title="Coming soon"
                  >
                    Game Centre
                    <span className="ml-1 rounded-full bg-[#fc4f7b] px-2 py-[1px] align-middle text-[11px] font-semibold uppercase tracking-wider text-white">
                      New
                    </span>
                  </div>

                  <button
                    onClick={() =>
                      (window.location.href =
                        "https://queenaritcircle.substack.com")
                    }
                    className="bg-[#fc4f7b] flex items-center text-white py-2 px-6 rounded-full font-semibold tracking-wide hover:opacity-90 transition mx-auto"
                  >
                    Join it’s Free
                  </button>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </header>

        {/* Hero Sections */}

        <RegularHero />
        {/* <HackathonHero /> */}
      </div>

      {/* Sections with IDs */}
      <div id="offer-section">
        <Offer />
      </div>

      <div id="about-section">
        <About />
      </div>

      <div id="events-section">
        <Events />
      </div>

      <div id="testimonials">
        <TestimonialCarousel />
      </div>

      <div id="faq">
        <FAQ />
      </div>

      <div>
        <Footer />
      </div>
    </>
  );
}
