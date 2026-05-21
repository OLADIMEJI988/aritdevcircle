import React from "react";
import { motion } from "framer-motion";
import innerbg from "../assets/eventcardinnerbg.webp";
import "./EventCards.css";

const itemVariants = {
  hidden: { opacity: 0, y: 20 },
  show: { opacity: 1, y: 0, transition: { duration: 0.5, ease: "easeOut" } },
};

export default function ChallengeCards({
  img,
  title,
  subtext,
  description,
  link,
  showButton = true,
}) {
  return (
    <div
      className="antialiased tracking-wide border border-[#FF4F76] flex justify-center items-center mobile:max-ssm:mx-[5%] pb-4 rounded-2xl 
                 mobile:max-lg:flex mobile:max-lg:flex-col
                 lg:block text-start hover:shadow-[0_0_8px_#FF4F76] cursor-pointer transition relative overflow-hidden p-3"
      style={{
        backgroundImage: `url(${innerbg})`,
        backgroundSize: "cover",
        backgroundPosition: "center",
      }}
    >
      <div className="absolute inset-0 bg-black bg-opacity-65 rounded-2xl pointer-events-none z-0"></div>

      <div className="relative z-10">
        <img
          src={img}
          alt="event"
          className="w-full rounded-2xl h-44 max-lg:h-48 lxl:h-52 object-cover object-center"
        />

        <motion.p className="text-white max-lg:text-[20px] text-[18px] lxl:text-xl mt-4 inter tracking-wide leading-8">
          {title}
        </motion.p>

        <motion.p className="text-white text-[12px] lxl:text-[13px] max-lg:mt-1 inter tracking-wider">
          {subtext}
        </motion.p>

        <motion.div className="flex items-center gap-[4px]">
          <p className="text-white leading-[22px] mt-3 text-[13px] lxl:text-[13px] tracking-wide">
            {description}
          </p>
        </motion.div>

        {showButton && (
          <button
            onClick={() => (window.location.href = link)}
            className="mt-5 mx-auto flex justify-center items-center
              bg-[#FF4F76] text-white w-full py-3 rounded-xl font-medium tracking-wider 
              hover:shadow-[0_0_8px_#FF4F76] cursor-pointer transition"
          >
            Register Now
          </button>
        )}
      </div>
    </div>
  );
}
